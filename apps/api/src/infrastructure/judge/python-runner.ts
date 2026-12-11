import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { promisify } from 'node:util';
import type { ProblemCodeRule, ProblemDraft, ProblemRunCase, ProblemRunResult } from '@starter/shared';

const execFileAsync = promisify(execFile);

export type FreeformPythonResult = {
  passed: boolean;
  stdout: string;
  error: string | null;
  durationMs: number;
};

export interface PythonRunner {
  evaluateProblem(params: {
    code: string;
    judgeMode: ProblemDraft['judgeMode'];
    referenceCode?: string;
    codeRules?: ProblemCodeRule[];
    tests: ProblemDraft['tests'];
    hideHiddenDetails: boolean;
  }): Promise<ProblemRunResult>;
  runFreeform(params: { code: string; customInput?: string }): Promise<FreeformPythonResult>;
}

const HARNESS_PY = `
import ast
import builtins
import contextlib
import io
import json
import sys
import time

ALLOWED_MODULES = {
    "math", "collections", "bisect", "heapq", "itertools", "functools",
    "statistics", "string", "re", "json", "copy", "random", "decimal", "fractions",
    "datetime", "time"
}

def safe_import(name, globals=None, locals=None, fromlist=(), level=0):
    root = (name or "").split(".")[0]
    if root not in ALLOWED_MODULES:
        raise ImportError(f"Module '{name}' không được phép sử dụng trong trình chấm.")
    return __import__(name, globals, locals, fromlist, level)

SAFE_BUILTINS = {
    name: getattr(builtins, name)
    for name in (
        "abs", "all", "any", "ascii", "bin", "bool", "bytearray", "bytes",
        "callable", "chr", "complex", "dict", "divmod", "enumerate", "filter",
        "float", "format", "frozenset", "getattr", "hasattr", "hash", "hex",
        "id", "input", "int", "isinstance", "issubclass", "iter", "len", "list",
        "map", "max", "min", "next", "object", "oct", "ord", "pow", "print",
        "range", "repr", "reversed", "round", "set", "slice", "sorted", "str",
        "sum", "tuple", "type", "zip",
        "Exception", "ValueError", "TypeError", "IndexError", "KeyError",
        "ZeroDivisionError", "RuntimeError", "StopIteration",
    )
    if hasattr(builtins, name)
}
SAFE_BUILTINS["__import__"] = safe_import
SAFE_BUILTINS["__build_class__"] = builtins.__build_class__

def find_entry_function(source):
    try:
        tree = ast.parse(source or "")
    except SyntaxError:
        return None
    names = [
        node.name for node in tree.body
        if isinstance(node, ast.FunctionDef) and not node.name.startswith("_")
    ]
    return names[-1] if names else None

def check_code_rules(tree, rules):
    rule_set = set(rules or [])
    if not rule_set:
        return None
    if "require_def" in rule_set:
        has_def = any(isinstance(node, ast.FunctionDef) for node in tree.body)
        if not has_def:
            return "Vi phạm quy định bài toán: cần định nghĩa hàm bằng từ khóa def."
    for node in ast.walk(tree):
        if "no_break" in rule_set and isinstance(node, ast.Break):
            return f"Vi phạm quy định (dòng {node.lineno}): không được dùng lệnh break."
        if isinstance(node, ast.Call):
            if "no_sort" in rule_set:
                if isinstance(node.func, ast.Name) and node.func.id == "sorted":
                    return f"Vi phạm quy định (dòng {node.lineno}): không được dùng hàm sorted()."
                if isinstance(node.func, ast.Attribute) and node.func.attr == "sort":
                    return f"Vi phạm quy định (dòng {node.lineno}): không được dùng phương thức .sort()."
            if "no_index" in rule_set:
                if isinstance(node.func, ast.Attribute) and node.func.attr == "index":
                    return f"Vi phạm quy định (dòng {node.lineno}): không được dùng phương thức .index()."
    return None

def values_equal(actual, expected):
    if isinstance(actual, bool) or isinstance(expected, bool):
        return isinstance(actual, bool) and isinstance(expected, bool) and actual == expected
    if isinstance(actual, (list, tuple)) and isinstance(expected, (list, tuple)):
        return type(actual) is type(expected) and len(actual) == len(expected) and all(values_equal(a, b) for a, b in zip(actual, expected))
    if isinstance(actual, float) or isinstance(expected, float):
        if isinstance(actual, (int, float)) and isinstance(expected, (int, float)):
            return abs(actual - expected) <= 1e-6
        return False
    return actual == expected

def extract_args(raw_input):
    text = (raw_input or "").strip()
    if not text:
        return []
    try:
        call_node = ast.parse(f"_fn({text})", mode="eval").body
        args = [ast.literal_eval(arg) for arg in call_node.args]
        args.extend(ast.literal_eval(kw.value) for kw in call_node.keywords)
        return args
    except Exception:
        pass
    try:
        mod = ast.parse(text, mode="exec")
        values = []
        for stmt in mod.body:
            if isinstance(stmt, ast.Assign):
                values.append(ast.literal_eval(stmt.value))
        if values:
            return values
    except Exception:
        pass
    return [ast.literal_eval(text)]

def run_cases(payload):
    code = payload.get("code") or ""
    judge_mode = payload.get("judgeMode") or "function"
    tests = payload.get("tests") or []
    reference_code = payload.get("referenceCode") or ""
    code_rules = payload.get("codeRules") or []
    started_all = time.perf_counter()
    total_weight = sum(int(t.get("weight", 1)) for t in tests)

    try:
        tree = ast.parse(code)
        rule_error = check_code_rules(tree, code_rules)
        if rule_error:
            return {
                "status": "error",
                "passedCount": 0,
                "totalCount": len(tests),
                "score": 0,
                "maxScore": total_weight,
                "durationMs": max(1, int((time.perf_counter() - started_all) * 1000)),
                "compileError": rule_error,
                "cases": [],
            }
        compiled = compile(tree, "<student>", "exec")
    except SyntaxError as exc:
        return {
            "status": "error",
            "passedCount": 0,
            "totalCount": len(tests),
            "score": 0,
            "maxScore": total_weight,
            "durationMs": max(1, int((time.perf_counter() - started_all) * 1000)),
            "compileError": f"Lỗi cú pháp dòng {exc.lineno}: {exc.msg}",
            "cases": [],
        }

    preferred_name = find_entry_function(reference_code)
    fallback_name = find_entry_function(code)
    cases = []
    passed_count = 0
    score = 0
    max_score = 0

    for idx, test in enumerate(tests):
        weight = int(test.get("weight", 1))
        max_score += weight
        raw_input = test.get("input", "")
        expected_raw = test.get("expected", "")
        visibility = test.get("visibility", "sample")
        t0 = time.perf_counter()
        stdout_buf = io.StringIO()
        actual_text = ""
        error_text = None
        passed = False

        try:
            env = {"__builtins__": SAFE_BUILTINS, "__name__": "__main__"}
            if judge_mode == "stdin":
                stdin_buf = io.StringIO(raw_input)
                old_stdin = sys.stdin
                sys.stdin = stdin_buf
                try:
                    with contextlib.redirect_stdout(stdout_buf):
                        exec(compiled, env)
                finally:
                    sys.stdin = old_stdin
                actual_text = stdout_buf.getvalue().replace("\\r\\n", "\\n").rstrip()
                expected_norm = expected_raw.replace("\\r\\n", "\\n").rstrip()
                passed = actual_text == expected_norm
            else:
                with contextlib.redirect_stdout(stdout_buf):
                    exec(compiled, env)
                fn = env.get(preferred_name) if preferred_name else None
                if not callable(fn) and fallback_name:
                    fn = env.get(fallback_name)
                if not callable(fn):
                    raise NameError(f"Không tìm thấy hàm '{preferred_name or fallback_name or 'main'}' trong bài làm.")
                args = extract_args(raw_input)
                with contextlib.redirect_stdout(stdout_buf):
                    result = fn(*args)
                printed = stdout_buf.getvalue().replace("\\r\\n", "\\n").strip()
                actual_text = repr(result) if result is not None else printed
                compare_target = result
                if result is None and printed:
                    try:
                        compare_target = ast.literal_eval(printed)
                    except Exception:
                        compare_target = printed
                try:
                    expected_val = ast.literal_eval(expected_raw.strip())
                    passed = values_equal(compare_target, expected_val)
                except Exception:
                    passed = actual_text.strip() == expected_raw.strip()
        except Exception as exc:
            error_text = f"{type(exc).__name__}: {exc}"

        if passed:
            passed_count += 1
            score += weight

        cases.append({
            "index": idx + 1,
            "visibility": visibility,
            "passed": passed,
            "input": raw_input,
            "expected": expected_raw,
            "actual": actual_text,
            "stdout": stdout_buf.getvalue(),
            "error": error_text,
            "durationMs": max(1, int((time.perf_counter() - t0) * 1000)),
            "weight": weight,
        })

    if passed_count == len(tests) and len(tests) > 0:
        status = "passed"
    elif passed_count > 0:
        status = "partial"
    elif any(case["error"] for case in cases):
        status = "error"
    else:
        status = "failed"

    return {
        "status": status,
        "passedCount": passed_count,
        "totalCount": len(tests),
        "score": score,
        "maxScore": max_score,
        "durationMs": max(1, int((time.perf_counter() - started_all) * 1000)),
        "compileError": None,
        "cases": cases,
    }

def run_freeform(payload):
    code = payload.get("code") or ""
    custom_input = payload.get("customInput") or ""
    t0 = time.perf_counter()
    try:
        compiled = compile(code, "<student>", "exec")
    except SyntaxError as exc:
        return {
            "passed": False,
            "stdout": "",
            "error": f"Lỗi cú pháp dòng {exc.lineno}: {exc.msg}",
            "durationMs": max(1, int((time.perf_counter() - t0) * 1000)),
        }

    stdout_buf = io.StringIO()
    stdin_buf = io.StringIO(custom_input)
    old_stdin = sys.stdin
    sys.stdin = stdin_buf
    try:
        env = {"__builtins__": SAFE_BUILTINS, "__name__": "__main__"}
        with contextlib.redirect_stdout(stdout_buf):
            exec(compiled, env)
        return {
            "passed": True,
            "stdout": stdout_buf.getvalue(),
            "error": None,
            "durationMs": max(1, int((time.perf_counter() - t0) * 1000)),
        }
    except Exception as exc:
        return {
            "passed": False,
            "stdout": stdout_buf.getvalue(),
            "error": f"{type(exc).__name__}: {exc}",
            "durationMs": max(1, int((time.perf_counter() - t0) * 1000)),
        }
    finally:
        sys.stdin = old_stdin

def main():
    raw = sys.stdin.read()
    payload = json.loads(raw)
    mode = payload.get("action")
    out = run_freeform(payload) if mode == "freeform" else run_cases(payload)
    sys.stdout.write(json.dumps(out, ensure_ascii=True))

if __name__ == "__main__":
    main()
`;

let resolvedPythonBin: string | null | undefined;

/** Tìm tệp thực thi Python 3 khả dụng trên môi trường hiện tại. */
async function findPythonBinary(): Promise<string | null> {
  if (resolvedPythonBin !== undefined) return resolvedPythonBin;
  const candidates = [
    process.env.PYTHON_BIN,
    'python3',
    'python',
    'C:\\Users\\ASUS\\AppData\\Local\\hermes\\hermes-agent\\venv\\Scripts\\python.exe',
  ].filter((item): item is string => Boolean(item));

  for (const candidate of candidates) {
    if (candidate.includes('\\') || candidate.includes('/')) {
      if (!existsSync(candidate)) continue;
    }
    try {
      await execFileAsync(candidate, ['--version'], { timeout: 2000 });
      resolvedPythonBin = candidate;
      return candidate;
    } catch {
      // Bỏ qua ứng viên không chạy được.
    }
  }
  resolvedPythonBin = null;
  return null;
}

async function invokePythonHarness<T>(payload: Record<string, unknown>): Promise<T> {
  const pythonBin = await findPythonBinary();
  if (!pythonBin) {
    throw new Error('Máy chủ chưa cấu hình trình thông dịch Python 3 (PYTHON_BIN).');
  }
  const child = execFileAsync(pythonBin, ['-I', '-X', 'utf8', '-c', HARNESS_PY], {
    timeout: 4000,
    maxBuffer: 512 * 1024,
    env: { PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
  });
  const proc = child.child;
  proc.stdin?.write(JSON.stringify(payload), 'utf-8');
  proc.stdin?.end();
  try {
    const { stdout } = await child;
    return JSON.parse(stdout) as T;
  } catch (error) {
    if (error instanceof Error && 'killed' in error && (error as { killed?: boolean }).killed) {
      throw new Error('Mã nguồn chạy quá thời gian cho phép (4 giây).');
    }
    throw new Error('Không thể thực thi trình chấm Python.');
  }
}

/** Mask chi tiết test ẩn trước khi trả kết quả về trình duyệt của học sinh. */
export function sanitizeRunResult(result: ProblemRunResult, hideHiddenDetails: boolean): ProblemRunResult {
  if (!hideHiddenDetails) return result;
  return {
    ...result,
    cases: result.cases.map((item): ProblemRunCase =>
      item.visibility === 'hidden'
        ? {
            index: item.index,
            visibility: item.visibility,
            passed: item.passed,
            durationMs: item.durationMs,
            weight: item.weight,
            ...(item.error ? { error: 'Không đạt test ẩn' } : {}),
          }
        : item,
    ),
  };
}

/** Bộ thực thi mã nguồn Python chạy cô lập cho chức năng chạy thử (Run & Debug) và nộp bài. */
export class LocalPythonRunner implements PythonRunner {
  async evaluateProblem({
    code,
    judgeMode,
    referenceCode,
    codeRules,
    tests,
    hideHiddenDetails,
  }: Parameters<PythonRunner['evaluateProblem']>[0]): Promise<ProblemRunResult> {
    try {
      const raw = await invokePythonHarness<ProblemRunResult>({
        action: 'cases',
        code,
        judgeMode,
        referenceCode: referenceCode ?? '',
        codeRules: codeRules ?? [],
        tests,
      });
      return sanitizeRunResult(raw, hideHiddenDetails);
    } catch (error) {
      const message = error instanceof Error && 'killed' in error && (error as { killed?: boolean }).killed
        ? 'Mã nguồn chạy quá thời gian cho phép (4 giây).'
        : error instanceof Error
          ? error.message
          : 'Không thể thực thi mã Python.';
      return {
        status: 'error',
        passedCount: 0,
        totalCount: tests.length,
        score: 0,
        maxScore: tests.reduce((acc, item) => acc + item.weight, 0),
        durationMs: 4000,
        compileError: message,
        cases: [],
      };
    }
  }

  async runFreeform({ code, customInput }: Parameters<PythonRunner['runFreeform']>[0]): Promise<FreeformPythonResult> {
    try {
      return await invokePythonHarness<FreeformPythonResult>({
        action: 'freeform',
        code,
        customInput: customInput ?? '',
      });
    } catch (error) {
      const message = error instanceof Error && 'killed' in error && (error as { killed?: boolean }).killed
        ? 'Mã nguồn chạy quá thời gian cho phép (4 giây).'
        : error instanceof Error
          ? error.message
          : 'Không thể thực thi mã Python.';
      return {
        passed: false,
        stdout: '',
        error: message,
        durationMs: 4000,
      };
    }
  }
}
