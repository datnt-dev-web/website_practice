'use client';
import dynamic from 'next/dynamic';
import { Skeleton } from 'antd';
import type { ComponentProps } from 'react';
import type Editor from '@monaco-editor/react';
import type { BeforeMount } from '@monaco-editor/react';

const Monaco = dynamic(() => import('@monaco-editor/react'), { ssr: false, loading: () => <Skeleton active paragraph={{ rows: 8 }} /> });

let pythonCompletionRegistered = false;

/** Đăng ký danh sách gợi ý từ khóa, hàm dựng sẵn và snippet Python một lần cho Monaco. */
const handleBeforeMount: BeforeMount = (monaco) => {
  if (pythonCompletionRegistered) return;
  pythonCompletionRegistered = true;

  monaco.languages.registerCompletionItemProvider('python', {
    provideCompletionItems: (
      model: { getWordUntilPosition: (pos: { lineNumber: number; column: number }) => { startColumn: number; endColumn: number } },
      position: { lineNumber: number; column: number },
    ) => {
      const word = model.getWordUntilPosition(position);
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };

      const keywords = [
        'and', 'as', 'assert', 'break', 'class', 'continue', 'def', 'del', 'elif', 'else',
        'except', 'False', 'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is',
        'lambda', 'None', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'True', 'try',
        'while', 'with', 'yield',
      ];

      const builtins = [
        'abs', 'all', 'any', 'bin', 'bool', 'dict', 'enumerate', 'float', 'input', 'int',
        'len', 'list', 'map', 'max', 'min', 'pow', 'print', 'range', 'reversed', 'round',
        'set', 'sorted', 'str', 'sum', 'tuple', 'type', 'zip',
      ];

      const snippets: Array<{ label: string; insertText: string; detail: string }> = [
        { label: 'def', insertText: 'def ${1:ten_ham}(${2:params}):\n    ${0:pass}', detail: 'Khai báo hàm Python' },
        { label: 'for-range', insertText: 'for ${1:i} in range(${2:n}):\n    ${0:pass}', detail: 'Vòng lặp for theo chỉ số' },
        { label: 'for-in', insertText: 'for ${1:item} in ${2:items}:\n    ${0:pass}', detail: 'Duyệt từng phần tử' },
        { label: 'while', insertText: 'while ${1:condition}:\n    ${0:pass}', detail: 'Vòng lặp while' },
        { label: 'if-else', insertText: 'if ${1:condition}:\n    ${2:pass}\nelse:\n    ${0:pass}', detail: 'Cấu trúc rẽ nhánh if-else' },
        { label: 'input-int-list', insertText: '${1:arr} = list(map(int, input().split()))', detail: 'Đọc mảng số nguyên trên một dòng' },
        { label: 'main', insertText: "if __name__ == '__main__':\n    ${0:pass}", detail: 'Điểm khởi chạy chương trình' },
      ];

      return {
        suggestions: [
          ...keywords.map((label) => ({
            label,
            kind: monaco.languages.CompletionItemKind.Keyword,
            insertText: label,
            range,
          })),
          ...builtins.map((label) => ({
            label,
            kind: monaco.languages.CompletionItemKind.Function,
            insertText: `${label}($1)`,
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            range,
          })),
          ...snippets.map((item) => ({
            label: item.label,
            kind: monaco.languages.CompletionItemKind.Snippet,
            insertText: item.insertText,
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            detail: item.detail,
            range,
          })),
        ],
      };
    },
  });
};

type Props = Pick<
  ComponentProps<typeof Editor>,
  'value' | 'defaultValue' | 'onChange' | 'onMount' | 'language' | 'theme' | 'height' | 'options'
>;

/** Trình soạn thảo mã nguồn Monaco có hỗ trợ gợi ý cú pháp khi lập trình. */
export function CodeEditor({ height = 300, options, ...props }: Props) {
  return (
    <Monaco
      beforeMount={handleBeforeMount}
      height={height}
      options={{
        automaticLayout: true,
        lineNumbers: 'on',
        autoClosingBrackets: 'always',
        autoIndent: 'full',
        quickSuggestions: true,
        suggestOnTriggerCharacters: true,
        tabCompletion: 'on',
        wordBasedSuggestions: 'currentDocument',
        snippetSuggestions: 'inline',
        minimap: { enabled: false },
        ...options,
      }}
      {...props}
    />
  );
}
