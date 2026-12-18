/**
 * Bộ 5 thuật toán trực quan hóa luồng chạy (HTML/CSS/JS tự chứa, chạy an toàn trong iframe CSP)
 * bám sát các chuyên đề Sắp xếp và Tìm kiếm trong chương trình Tin học 11 của dự án.
 */

const SHARED_CSS = `
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: #f8fafc;
    color: #0f172a;
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    font-size: 14px;
    line-height: 1.5;
  }
  .app {
    max-width: 1120px;
    margin: 0 auto;
    padding: 16px;
    display: grid;
    gap: 14px;
  }
  .card {
    background: #ffffff;
    border: 1px solid #e2e8f0;
    border-radius: 12px;
    padding: 14px 16px;
  }
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 10px;
  }
  .field {
    display: grid;
    gap: 4px;
    min-width: 140px;
  }
  .field.grow { flex: 1 1 220px; }
  .field label {
    font-size: 12px;
    font-weight: 600;
    color: #475569;
  }
  input[type="text"], input[type="number"], select {
    height: 34px;
    padding: 0 10px;
    border: 1px solid #cbd5e1;
    border-radius: 8px;
    font: inherit;
    color: #0f172a;
    background: #fff;
  }
  button {
    height: 34px;
    padding: 0 12px;
    border-radius: 8px;
    border: 1px solid #cbd5e1;
    background: #fff;
    color: #0f172a;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  button:hover:not(:disabled) { border-color: #2563eb; color: #1d4ed8; }
  button:disabled { opacity: 0.45; cursor: not-allowed; }
  button.primary {
    background: #0f766e;
    border-color: #0f766e;
    color: #ffffff;
  }
  button.primary:hover:not(:disabled) { background: #0d9488; border-color: #0d9488; color: #fff; }
  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-top: 10px;
    padding-top: 10px;
    border-top: 1px solid #f1f5f9;
  }
  .btn-group { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .speed-box { display: flex; align-items: center; gap: 8px; font-size: 12px; color: #475569; font-weight: 600; }
  .grid-main {
    display: grid;
    grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
    gap: 14px;
    align-items: start;
  }
  .section-title {
    margin: 0 0 10px;
    font-size: 13px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: #475569;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }
  .step-badge {
    font-size: 12px;
    font-weight: 600;
    text-transform: none;
    letter-spacing: 0;
    color: #0f766e;
    background: #ccfbf1;
    padding: 2px 9px;
    border-radius: 999px;
  }
  .array-wrap {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    padding: 16px 8px 10px;
    min-height: 124px;
    align-items: flex-end;
    justify-content: center;
    background: #f8fafc;
    border: 1px dashed #cbd5e1;
    border-radius: 10px;
  }
  .cell {
    min-width: 56px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
    transition: transform 0.2s ease, opacity 0.2s ease;
  }
  .cell.dimmed { opacity: 0.35; }
  .cell-box {
    width: 56px;
    height: 52px;
    border-radius: 10px;
    border: 2px solid #cbd5e1;
    background: #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 17px;
    font-weight: 700;
    color: #0f172a;
    transition: all 0.2s ease;
  }
  .cell.compare .cell-box {
    border-color: #f59e0b;
    background: #fef3c7;
    color: #92400e;
    transform: translateY(-4px);
  }
  .cell.swap .cell-box, .cell.pivot .cell-box {
    border-color: #7c3aed;
    background: #ede9fe;
    color: #5b21b6;
    transform: translateY(-6px);
  }
  .cell.found .cell-box, .cell.sorted .cell-box {
    border-color: #10b981;
    background: #d1fae5;
    color: #065f46;
  }
  .cell.active-i .cell-box {
    border-color: #2563eb;
    background: #dbeafe;
    color: #1e40af;
  }
  .cell-idx {
    font-size: 11px;
    font-weight: 600;
    color: #64748b;
    font-family: ui-monospace, Consolas, monospace;
  }
  .cell-tags {
    min-height: 20px;
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
    justify-content: center;
  }
  .ptr-tag {
    font-size: 10px;
    font-weight: 700;
    padding: 1px 5px;
    border-radius: 4px;
    font-family: ui-monospace, Consolas, monospace;
    background: #e2e8f0;
    color: #334155;
  }
  .ptr-tag.blue { background: #dbeafe; color: #1d4ed8; }
  .ptr-tag.amber { background: #fef3c7; color: #b45309; }
  .ptr-tag.purple { background: #ede9fe; color: #6d28d9; }
  .ptr-tag.green { background: #d1fae5; color: #047857; }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    margin-top: 10px;
    font-size: 12px;
    color: #475569;
  }
  .legend-item { display: inline-flex; align-items: center; gap: 5px; }
  .dot { width: 10px; height: 10px; border-radius: 3px; display: inline-block; border: 1px solid rgba(0,0,0,0.15); }
  .explain {
    margin-top: 12px;
    padding: 10px 12px;
    border-radius: 8px;
    background: #f0fdfa;
    border-left: 4px solid #0f766e;
    color: #134e4a;
    font-weight: 500;
  }
  .vars {
    margin-top: 10px;
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .var-chip {
    background: #f1f5f9;
    border: 1px solid #e2e8f0;
    border-radius: 8px;
    padding: 4px 10px;
    font-family: ui-monospace, Consolas, monospace;
    font-size: 12.5px;
  }
  .var-chip b { color: #0f766e; }
  .code-box {
    background: #0f172a;
    color: #e2e8f0;
    border-radius: 10px;
    padding: 10px 0;
    font-family: ui-monospace, Consolas, monospace;
    font-size: 12.5px;
    line-height: 1.65;
    overflow-x: auto;
  }
  .code-line {
    display: flex;
    padding: 1px 12px;
    white-space: pre;
    border-left: 3px solid transparent;
  }
  .code-line.active {
    background: rgba(20, 184, 166, 0.24);
    border-left-color: #2dd4bf;
    color: #ffffff;
  }
  .ln {
    width: 24px;
    flex: 0 0 24px;
    color: #64748b;
    user-select: none;
    text-align: right;
    margin-right: 10px;
  }
  .trace-list {
    margin: 10px 0 0;
    padding: 0;
    list-style: none;
    max-height: 138px;
    overflow-y: auto;
    display: grid;
    gap: 4px;
    font-size: 12px;
    font-family: ui-monospace, Consolas, monospace;
  }
  .trace-list li {
    padding: 4px 8px;
    border-radius: 6px;
    background: #f8fafc;
    border: 1px solid #e2e8f0;
    color: #334155;
  }
  .trace-list li.current {
    background: #eff6ff;
    border-color: #93c5fd;
    color: #1e3a8a;
    font-weight: 600;
  }
  .err {
    margin-top: 8px;
    color: #dc2626;
    font-size: 12.5px;
    font-weight: 600;
  }
  @media (max-width: 820px) {
    .grid-main { grid-template-columns: 1fr; }
  }
`;

function buildVisualizerHtml({ heading, subtitle, controlsHtml, legendHtml, engineJs }) {
  return `
<style>${SHARED_CSS}</style>
<div class="app">
  <div class="card">
    <div style="display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
      <div>
        <h2 style="margin:0;font-size:18px;">${heading}</h2>
        <div style="font-size:13px;color:#475569;margin-top:2px;">${subtitle}</div>
      </div>
    </div>
    <div class="toolbar">
      ${controlsHtml}
      <button type="button" class="primary" id="btn-apply">Nạp dữ liệu</button>
      <button type="button" id="btn-random">Ngẫu nhiên</button>
    </div>
    <div id="input-error" class="err" style="display:none;"></div>
    <div class="controls">
      <div class="btn-group">
        <button type="button" class="primary" id="btn-play">▶ Chạy tự động</button>
        <button type="button" id="btn-prev">◀ Bước trước</button>
        <button type="button" id="btn-next">Bước tiếp ▶</button>
        <button type="button" id="btn-reset">↺ Đặt lại</button>
      </div>
      <div class="speed-box">
        <span>Tốc độ</span>
        <input type="range" id="speed-range" min="1" max="5" value="3" />
        <span id="speed-label">1.0x</span>
      </div>
    </div>
  </div>

  <div class="grid-main">
    <div class="card">
      <div class="section-title">
        <span>Trạng thái mảng &amp; biến</span>
        <span class="step-badge" id="step-counter">Bước 0 / 0</span>
      </div>
      <div class="array-wrap" id="array-wrap"></div>
      <div class="legend">${legendHtml}</div>
      <div class="vars" id="vars-wrap"></div>
      <div class="explain" id="explain-box"></div>
    </div>

    <div class="card">
      <div class="section-title"><span>Luồng chạy mã Python</span></div>
      <div class="code-box" id="code-box"></div>
      <div class="section-title" style="margin-top:12px;"><span>Nhật ký theo bước</span></div>
      <ul class="trace-list" id="trace-list"></ul>
    </div>
  </div>
</div>
<script>
(function () {
  const SPEED_MS = [1400, 1000, 680, 420, 220];
  const SPEED_TEXT = ['0.5x', '0.7x', '1.0x', '1.6x', '3.0x'];

  let steps = [];
  let stepIndex = 0;
  let timer = null;

  const $ = (id) => document.getElementById(id);
  const elArray = $('array-wrap');
  const elVars = $('vars-wrap');
  const elExplain = $('explain-box');
  const elCode = $('code-box');
  const elTrace = $('trace-list');
  const elCounter = $('step-counter');
  const elErr = $('input-error');
  const btnPlay = $('btn-play');
  const btnPrev = $('btn-prev');
  const btnNext = $('btn-next');
  const speedRange = $('speed-range');
  const speedLabel = $('speed-label');

  function parseArrayInput(text, minLen, maxLen) {
    const parts = String(text || '').split(/[,\\s]+/).map((s) => s.trim()).filter(Boolean);
    if (parts.length < minLen || parts.length > maxLen) {
      throw new Error('Vui lòng nhập từ ' + minLen + ' đến ' + maxLen + ' số hợp lệ.');
    }
    const nums = parts.map((p) => {
      const n = Number(p);
      if (!Number.isFinite(n)) throw new Error('Giá trị "' + p + '" không phải là số hợp lệ.');
      return n;
    });
    return nums;
  }

  function stopAuto() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    btnPlay.textContent = '▶ Chạy tự động';
  }

  function startAuto() {
    stopAuto();
    if (stepIndex >= steps.length - 1) stepIndex = 0;
    const ms = SPEED_MS[Number(speedRange.value) - 1] || 680;
    btnPlay.textContent = '⏸ Tạm dừng';
    renderStep();
    timer = setInterval(() => {
      if (stepIndex >= steps.length - 1) {
        stopAuto();
        return;
      }
      stepIndex += 1;
      renderStep();
    }, ms);
  }

  function renderCode(lines, activeLine) {
    elCode.textContent = '';
    lines.forEach((lineText, idx) => {
      const row = document.createElement('div');
      row.className = 'code-line' + (activeLine === idx ? ' active' : '');
      const ln = document.createElement('span');
      ln.className = 'ln';
      ln.textContent = String(idx + 1);
      const code = document.createElement('span');
      code.textContent = lineText;
      row.appendChild(ln);
      row.appendChild(code);
      elCode.appendChild(row);
    });
  }

  function renderStep() {
    const s = steps[stepIndex];
    if (!s) return;
    elCounter.textContent = 'Bước ' + (stepIndex + 1) + ' / ' + steps.length;
    btnPrev.disabled = stepIndex <= 0;
    btnNext.disabled = stepIndex >= steps.length - 1;

    elArray.textContent = '';
    s.arr.forEach((val, idx) => {
      const cell = document.createElement('div');
      const classes = ['cell'];
      if (s.classes && s.classes[idx]) classes.push(s.classes[idx]);
      if (s.dimmed && s.dimmed(idx)) classes.push('dimmed');
      cell.className = classes.join(' ');

      const tags = document.createElement('div');
      tags.className = 'cell-tags';
      if (s.ptrs && s.ptrs[idx]) {
        s.ptrs[idx].forEach((p) => {
          const span = document.createElement('span');
          span.className = 'ptr-tag ' + (p.color || '');
          span.textContent = p.label;
          tags.appendChild(span);
        });
      }

      const box = document.createElement('div');
      box.className = 'cell-box';
      box.textContent = String(val);

      const idxEl = document.createElement('div');
      idxEl.className = 'cell-idx';
      idxEl.textContent = '[' + idx + ']';

      cell.appendChild(tags);
      cell.appendChild(box);
      cell.appendChild(idxEl);
      elArray.appendChild(cell);
    });

    elVars.textContent = '';
    (s.vars || []).forEach(([k, v]) => {
      const chip = document.createElement('div');
      chip.className = 'var-chip';
      const label = document.createElement('span');
      label.textContent = k + ' = ';
      const val = document.createElement('b');
      val.textContent = String(v);
      chip.appendChild(label);
      chip.appendChild(val);
      elVars.appendChild(chip);
    });

    elExplain.textContent = s.explain || '';
    renderCode(s.codeLines, s.line);

    elTrace.textContent = '';
    const logs = s.logs || [];
    logs.forEach((entry, idx) => {
      const li = document.createElement('li');
      if (idx === logs.length - 1) li.className = 'current';
      li.textContent = entry;
      elTrace.appendChild(li);
    });
    elTrace.scrollTop = elTrace.scrollHeight;
  }

  function showError(msg) {
    if (!msg) {
      elErr.style.display = 'none';
      elErr.textContent = '';
      return;
    }
    elErr.style.display = 'block';
    elErr.textContent = msg;
  }

  btnPlay.addEventListener('click', () => {
    if (timer) stopAuto();
    else startAuto();
  });
  btnPrev.addEventListener('click', () => {
    stopAuto();
    if (stepIndex > 0) { stepIndex -= 1; renderStep(); }
  });
  btnNext.addEventListener('click', () => {
    stopAuto();
    if (stepIndex < steps.length - 1) { stepIndex += 1; renderStep(); }
  });
  $('btn-reset').addEventListener('click', () => {
    stopAuto();
    stepIndex = 0;
    renderStep();
  });
  speedRange.addEventListener('input', () => {
    speedLabel.textContent = SPEED_TEXT[Number(speedRange.value) - 1] || '1.0x';
    if (timer) startAuto();
  });

  function setSteps(nextSteps) {
    stopAuto();
    steps = nextSteps;
    stepIndex = 0;
    renderStep();
  }

  ${engineJs}
})();
</script>
`;
}

const bubbleSortHtml = buildVisualizerHtml({
  heading: 'Sắp xếp nổi bọt (Bubble Sort)',
  subtitle: 'So sánh từng cặp liền kề kq[j] và kq[j + 1] để đẩy phần tử lớn nhất (hoặc nhỏ nhất) về cuối mỗi lượt.',
  controlsHtml: `
    <div class="field grow">
      <label for="inp-arr">Mảng số (cách nhau bởi dấu phẩy hoặc khoảng trắng)</label>
      <input type="text" id="inp-arr" value="8, 5, 9, 6, 7" />
    </div>
    <div class="field">
      <label for="inp-order">Thứ tự</label>
      <select id="inp-order">
        <option value="asc">Tăng dần (&gt;)</option>
        <option value="desc">Giảm dần (&lt;)</option>
      </select>
    </div>
  `,
  legendHtml: `
    <span class="legend-item"><span class="dot" style="background:#fef3c7;border-color:#f59e0b;"></span>Đang so sánh kq[j] &amp; kq[j+1]</span>
    <span class="legend-item"><span class="dot" style="background:#ede9fe;border-color:#7c3aed;"></span>Vừa đổi chỗ</span>
    <span class="legend-item"><span class="dot" style="background:#d1fae5;border-color:#10b981;"></span>Đã đúng vị trí cuối</span>
  `,
  engineJs: `
    function buildSteps() {
      showError('');
      const arr = parseArrayInput($('inp-arr').value, 2, 12);
      const asc = $('inp-order').value === 'asc';
      const op = asc ? '>' : '<';
      const codeLines = [
        'kq = ds.copy()',
        'n = len(kq)',
        'for i in range(n - 1):',
        '    for j in range(n - 1 - i):',
        '        if kq[j] ' + op + ' kq[j + 1]:',
        '            kq[j], kq[j + 1] = kq[j + 1], kq[j]',
        'print(kq)',
      ];
      const kq = arr.slice();
      const n = kq.length;
      const out = [];
      const logs = ['Khởi tạo kq = [' + kq.join(', ') + ']'];
      let swaps = 0;

      const sortedClasses = (sortedFrom) => {
        const cls = {};
        for (let k = sortedFrom; k < n; k++) cls[k] = 'sorted';
        return cls;
      };

      out.push({
        arr: kq.slice(),
        classes: {},
        ptrs: {},
        vars: [['n', n], ['so_lan_doi', swaps]],
        explain: 'Bắt đầu với danh sách ' + n + ' phần tử.',
        codeLines,
        line: 0,
        logs: logs.slice(),
      });

      for (let i = 0; i < n - 1; i++) {
        let swappedInPass = false;
        for (let j = 0; j < n - 1 - i; j++) {
          const baseCls = sortedClasses(n - i);
          baseCls[j] = 'compare';
          baseCls[j + 1] = 'compare';
          out.push({
            arr: kq.slice(),
            classes: baseCls,
            ptrs: { [j]: [{ label: 'j', color: 'amber' }], [j + 1]: [{ label: 'j+1', color: 'amber' }] },
            vars: [['i', i], ['j', j], ['kq[j]', kq[j]], ['kq[j+1]', kq[j + 1]], ['so_lan_doi', swaps]],
            explain: 'Lượt i = ' + i + ': so sánh kq[' + j + '] (' + kq[j] + ') ' + op + ' kq[' + (j + 1) + '] (' + kq[j + 1] + ').',
            codeLines,
            line: 4,
            logs: logs.slice(),
          });

          const needSwap = asc ? kq[j] > kq[j + 1] : kq[j] < kq[j + 1];
          if (needSwap) {
            const tmp = kq[j];
            kq[j] = kq[j + 1];
            kq[j + 1] = tmp;
            swaps += 1;
            swappedInPass = true;
            const swapCls = sortedClasses(n - i);
            swapCls[j] = 'swap';
            swapCls[j + 1] = 'swap';
            out.push({
              arr: kq.slice(),
              classes: swapCls,
              ptrs: { [j]: [{ label: 'j', color: 'purple' }], [j + 1]: [{ label: 'j+1', color: 'purple' }] },
              vars: [['i', i], ['j', j], ['so_lan_doi', swaps]],
              explain: 'Đổi chỗ ' + kq[j + 1] + ' và ' + kq[j] + ' vì thỏa điều kiện ' + op + '.',
              codeLines,
              line: 5,
              logs: logs.slice(),
            });
          }
        }
        logs.push('Sau lượt i = ' + i + ': [' + kq.join(', ') + ']');
        out.push({
          arr: kq.slice(),
          classes: sortedClasses(n - 1 - i),
          ptrs: { [n - 1 - i]: [{ label: 'cố định', color: 'green' }] },
          vars: [['i', i], ['so_lan_doi', swaps]],
          explain: 'Kết thúc lượt i = ' + i + (swappedInPass ? '' : ' (không có đổi chỗ nào)') + ': phần tử ' + kq[n - 1 - i] + ' đã cố định ở cuối.',
          codeLines,
          line: 2,
          logs: logs.slice(),
        });
      }

      logs.push('Hoàn tất: [' + kq.join(', ') + ']');
      out.push({
        arr: kq.slice(),
        classes: sortedClasses(0),
        ptrs: {},
        vars: [['kết quả', '[' + kq.join(', ') + ']'], ['tổng đổi chỗ', swaps]],
        explain: 'Sắp xếp hoàn tất! Toàn bộ mảng đã đúng thứ tự.',
        codeLines,
        line: 6,
        logs: logs.slice(),
      });
      return out;
    }

    $('btn-apply').addEventListener('click', () => {
      try { setSteps(buildSteps()); } catch (e) { showError(e.message); }
    });
    $('btn-random').addEventListener('click', () => {
      const len = 5 + Math.floor(Math.random() * 3);
      const vals = Array.from({ length: len }, () => 1 + Math.floor(Math.random() * 19));
      $('inp-arr').value = vals.join(', ');
      setSteps(buildSteps());
    });
    $('inp-order').addEventListener('change', () => {
      try { setSteps(buildSteps()); } catch (e) { showError(e.message); }
    });
    setSteps(buildSteps());
  `,
});

const selectionSortHtml = buildVisualizerHtml({
  heading: 'Sắp xếp chọn (Selection Sort)',
  subtitle: 'Mỗi lượt tìm phần tử nhỏ nhất (hoặc lớn nhất) trong đoạn chưa sắp xếp [i..n-1] rồi đưa về đầu đoạn.',
  controlsHtml: `
    <div class="field grow">
      <label for="inp-arr">Mảng số</label>
      <input type="text" id="inp-arr" value="4, 2, 5, 1, 3" />
    </div>
    <div class="field">
      <label for="inp-order">Thứ tự</label>
      <select id="inp-order">
        <option value="asc">Tăng dần (tìm min)</option>
        <option value="desc">Giảm dần (tìm max)</option>
      </select>
    </div>
  `,
  legendHtml: `
    <span class="legend-item"><span class="dot" style="background:#d1fae5;border-color:#10b981;"></span>Phần đã sắp xếp</span>
    <span class="legend-item"><span class="dot" style="background:#dbeafe;border-color:#2563eb;"></span>Vị trí chọn (best_idx)</span>
    <span class="legend-item"><span class="dot" style="background:#fef3c7;border-color:#f59e0b;"></span>Đang xét kq[j]</span>
    <span class="legend-item"><span class="dot" style="background:#ede9fe;border-color:#7c3aed;"></span>Hoán đổi về vị trí i</span>
  `,
  engineJs: `
    function buildSteps() {
      showError('');
      const arr = parseArrayInput($('inp-arr').value, 2, 12);
      const asc = $('inp-order').value === 'asc';
      const idxName = asc ? 'min_idx' : 'max_idx';
      const op = asc ? '<' : '>';
      const codeLines = [
        'kq = ds.copy()',
        'n = len(kq)',
        'for i in range(n - 1):',
        '    ' + idxName + ' = i',
        '    for j in range(i + 1, n):',
        '        if kq[j] ' + op + ' kq[' + idxName + ']:',
        '            ' + idxName + ' = j',
        '    if ' + idxName + ' != i:',
        '        kq[i], kq[' + idxName + '] = kq[' + idxName + '], kq[i]',
        'print(kq)',
      ];
      const kq = arr.slice();
      const n = kq.length;
      const out = [];
      const logs = ['Khởi tạo kq = [' + kq.join(', ') + ']'];

      const sortedPrefix = (count) => {
        const cls = {};
        for (let k = 0; k < count; k++) cls[k] = 'sorted';
        return cls;
      };

      out.push({
        arr: kq.slice(),
        classes: {},
        ptrs: {},
        vars: [['n', n]],
        explain: 'Bắt đầu Selection Sort trên ' + n + ' phần tử.',
        codeLines,
        line: 0,
        logs: logs.slice(),
      });

      for (let i = 0; i < n - 1; i++) {
        let bestIdx = i;
        const initCls = sortedPrefix(i);
        initCls[bestIdx] = 'active-i';
        out.push({
          arr: kq.slice(),
          classes: initCls,
          ptrs: { [i]: [{ label: 'i & ' + idxName, color: 'blue' }] },
          vars: [['i', i], [idxName, bestIdx], ['kq[' + idxName + ']', kq[bestIdx]]],
          explain: 'Lượt i = ' + i + ': tạm chọn ' + idxName + ' = ' + i + ' (giá trị ' + kq[bestIdx] + ').',
          codeLines,
          line: 3,
          logs: logs.slice(),
        });

        for (let j = i + 1; j < n; j++) {
          const cmpCls = sortedPrefix(i);
          cmpCls[bestIdx] = 'active-i';
          cmpCls[j] = 'compare';
          const ptrs = {};
          ptrs[bestIdx] = [{ label: idxName, color: 'blue' }];
          ptrs[j] = [{ label: 'j', color: 'amber' }];
          if (i !== bestIdx) ptrs[i] = [{ label: 'i', color: '' }];

          out.push({
            arr: kq.slice(),
            classes: cmpCls,
            ptrs,
            vars: [['i', i], [idxName, bestIdx], ['j', j], ['kq[j]', kq[j]], ['kq[' + idxName + ']', kq[bestIdx]]],
            explain: 'So sánh kq[' + j + '] (' + kq[j] + ') ' + op + ' kq[' + bestIdx + '] (' + kq[bestIdx] + ').',
            codeLines,
            line: 5,
            logs: logs.slice(),
          });

          const better = asc ? kq[j] < kq[bestIdx] : kq[j] > kq[bestIdx];
          if (better) {
            bestIdx = j;
            const updCls = sortedPrefix(i);
            updCls[bestIdx] = 'active-i';
            const updPtrs = {};
            if (i !== bestIdx) updPtrs[i] = [{ label: 'i', color: '' }];
            updPtrs[bestIdx] = [{ label: idxName, color: 'blue' }];
            out.push({
              arr: kq.slice(),
              classes: updCls,
              ptrs: updPtrs,
              vars: [['i', i], [idxName, bestIdx], ['kq[' + idxName + ']', kq[bestIdx]]],
              explain: 'Cập nhật ' + idxName + ' = ' + bestIdx + ' (giá trị ' + kq[bestIdx] + ').',
              codeLines,
              line: 6,
              logs: logs.slice(),
            });
          }
        }

        if (bestIdx !== i) {
          const tmp = kq[i];
          kq[i] = kq[bestIdx];
          kq[bestIdx] = tmp;
          const swCls = sortedPrefix(i);
          swCls[i] = 'swap';
          swCls[bestIdx] = 'swap';
          out.push({
            arr: kq.slice(),
            classes: swCls,
            ptrs: { [i]: [{ label: 'i', color: 'purple' }], [bestIdx]: [{ label: idxName, color: 'purple' }] },
            vars: [['i', i], [idxName, bestIdx]],
            explain: 'Đổi chỗ kq[' + i + '] và kq[' + bestIdx + '] để đưa ' + kq[i] + ' về vị trí i.',
            codeLines,
            line: 8,
            logs: logs.slice(),
          });
        }
        logs.push('Sau lượt i = ' + i + ': [' + kq.join(', ') + ']');
      }

      logs.push('Hoàn tất: [' + kq.join(', ') + ']');
      out.push({
        arr: kq.slice(),
        classes: sortedPrefix(n),
        ptrs: {},
        vars: [['kết quả', '[' + kq.join(', ') + ']']],
        explain: 'Sắp xếp chọn hoàn tất!',
        codeLines,
        line: 9,
        logs: logs.slice(),
      });
      return out;
    }

    $('btn-apply').addEventListener('click', () => {
      try { setSteps(buildSteps()); } catch (e) { showError(e.message); }
    });
    $('btn-random').addEventListener('click', () => {
      const len = 5 + Math.floor(Math.random() * 3);
      const vals = Array.from({ length: len }, () => 1 + Math.floor(Math.random() * 19));
      $('inp-arr').value = vals.join(', ');
      setSteps(buildSteps());
    });
    $('inp-order').addEventListener('change', () => {
      try { setSteps(buildSteps()); } catch (e) { showError(e.message); }
    });
    setSteps(buildSteps());
  `,
});

const interchangeSortHtml = buildVisualizerHtml({
  heading: 'Sắp xếp đổi chỗ trực tiếp (Interchange Sort)',
  subtitle: 'Thuật toán trọng tâm Bài 8 & 9 Tin học 11: cố định i, duyệt j phía sau và đổi chỗ qua biến tạm tam.',
  controlsHtml: `
    <div class="field grow">
      <label for="inp-arr">Mảng số</label>
      <input type="text" id="inp-arr" value="4, 1, 3, 2" />
    </div>
    <div class="field">
      <label for="inp-order">Thứ tự</label>
      <select id="inp-order">
        <option value="asc">Tăng dần (Bài 8)</option>
        <option value="desc">Giảm dần (Bài 9)</option>
      </select>
    </div>
  `,
  legendHtml: `
    <span class="legend-item"><span class="dot" style="background:#d1fae5;border-color:#10b981;"></span>Đã cố định</span>
    <span class="legend-item"><span class="dot" style="background:#dbeafe;border-color:#2563eb;"></span>Phần tử mốc a[i]</span>
    <span class="legend-item"><span class="dot" style="background:#fef3c7;border-color:#f59e0b;"></span>Phần tử so sánh a[j]</span>
    <span class="legend-item"><span class="dot" style="background:#ede9fe;border-color:#7c3aed;"></span>Đổi chỗ qua biến tạm tam</span>
  `,
  engineJs: `
    function buildSteps() {
      showError('');
      const arr = parseArrayInput($('inp-arr').value, 2, 12);
      const asc = $('inp-order').value === 'asc';
      const op = asc ? '>' : '<';
      const codeLines = [
        'n = len(a)',
        'for i in range(n - 1):',
        '    for j in range(i + 1, n):',
        '        if a[i] ' + op + ' a[j]:',
        '            tam = a[i]',
        '            a[i] = a[j]',
        '            a[j] = tam',
        'print(a)',
      ];
      const a = arr.slice();
      const n = a.length;
      const out = [];
      const logs = ['Ban đầu a = [' + a.join(', ') + ']'];

      const prefixCls = (doneCount) => {
        const cls = {};
        for (let k = 0; k < doneCount; k++) cls[k] = 'sorted';
        return cls;
      };

      out.push({
        arr: a.slice(),
        classes: {},
        ptrs: {},
        vars: [['n', n], ['tam', '—']],
        explain: 'Khởi tạo mảng a có ' + n + ' phần tử.',
        codeLines,
        line: 0,
        logs: logs.slice(),
      });

      for (let i = 0; i < n - 1; i++) {
        for (let j = i + 1; j < n; j++) {
          const cmpCls = prefixCls(i);
          cmpCls[i] = 'active-i';
          cmpCls[j] = 'compare';
          out.push({
            arr: a.slice(),
            classes: cmpCls,
            ptrs: { [i]: [{ label: 'i', color: 'blue' }], [j]: [{ label: 'j', color: 'amber' }] },
            vars: [['i', i], ['j', j], ['a[i]', a[i]], ['a[j]', a[j]], ['tam', '—']],
            explain: 'So sánh a[' + i + '] (' + a[i] + ') ' + op + ' a[' + j + '] (' + a[j] + ').',
            codeLines,
            line: 3,
            logs: logs.slice(),
          });

          const needSwap = asc ? a[i] > a[j] : a[i] < a[j];
          if (needSwap) {
            const tam = a[i];
            a[i] = a[j];
            a[j] = tam;
            const swCls = prefixCls(i);
            swCls[i] = 'swap';
            swCls[j] = 'swap';
            out.push({
              arr: a.slice(),
              classes: swCls,
              ptrs: { [i]: [{ label: 'i', color: 'purple' }], [j]: [{ label: 'j', color: 'purple' }] },
              vars: [['i', i], ['j', j], ['tam', tam], ['a[i] mới', a[i]], ['a[j] mới', a[j]]],
              explain: 'Dùng tam = ' + tam + ' để đổi chỗ a[' + i + '] và a[' + j + '].',
              codeLines,
              line: 6,
              logs: logs.slice(),
            });
          }
        }
        logs.push('Sau lượt i = ' + i + ': [' + a.join(', ') + ']');
        out.push({
          arr: a.slice(),
          classes: prefixCls(i + 1),
          ptrs: { [i]: [{ label: 'xong', color: 'green' }] },
          vars: [['i', i], ['a[i]', a[i]]],
          explain: 'Hoàn tất lượt i = ' + i + ': vị trí ' + i + ' cố định giá trị ' + a[i] + '.',
          codeLines,
          line: 1,
          logs: logs.slice(),
        });
      }

      logs.push('Kết quả: [' + a.join(', ') + ']');
      out.push({
        arr: a.slice(),
        classes: prefixCls(n),
        ptrs: {},
        vars: [['kết quả', '[' + a.join(', ') + ']']],
        explain: 'Hoàn thành sắp xếp đổi chỗ trực tiếp!',
        codeLines,
        line: 7,
        logs: logs.slice(),
      });
      return out;
    }

    $('btn-apply').addEventListener('click', () => {
      try { setSteps(buildSteps()); } catch (e) { showError(e.message); }
    });
    $('btn-random').addEventListener('click', () => {
      const len = 4 + Math.floor(Math.random() * 3);
      const vals = Array.from({ length: len }, () => 1 + Math.floor(Math.random() * 15));
      $('inp-arr').value = vals.join(', ');
      setSteps(buildSteps());
    });
    $('inp-order').addEventListener('change', () => {
      if ($('inp-arr').value.trim() === '4, 1, 3, 2' && $('inp-order').value === 'desc') {
        $('inp-arr').value = '6, 10, 7, 9';
      } else if ($('inp-arr').value.trim() === '6, 10, 7, 9' && $('inp-order').value === 'asc') {
        $('inp-arr').value = '4, 1, 3, 2';
      }
      try { setSteps(buildSteps()); } catch (e) { showError(e.message); }
    });
    setSteps(buildSteps());
  `,
});

const linearSearchHtml = buildVisualizerHtml({
  heading: 'Tìm kiếm tuần tự trong mảng (Linear Search)',
  subtitle: 'Duyệt từ trái sang phải (Bài 10, 11, 12 Tin học 11): hỗ trợ tìm lần đầu, tất cả hoặc lần cuối.',
  controlsHtml: `
    <div class="field grow">
      <label for="inp-arr">Mảng a</label>
      <input type="text" id="inp-arr" value="4, 7, 2, 7, 9" />
    </div>
    <div class="field" style="min-width:96px;max-width:120px;">
      <label for="inp-x">Giá trị x</label>
      <input type="number" id="inp-x" value="7" />
    </div>
    <div class="field">
      <label for="inp-mode">Chế độ tìm</label>
      <select id="inp-mode">
        <option value="first">Lần đầu tiên (Bài 10)</option>
        <option value="all">Tất cả vị trí (Bài 11)</option>
        <option value="last">Lần cuối cùng (Bài 12)</option>
      </select>
    </div>
  `,
  legendHtml: `
    <span class="legend-item"><span class="dot" style="background:#fef3c7;border-color:#f59e0b;"></span>Đang kiểm tra a[i] == x</span>
    <span class="legend-item"><span class="dot" style="background:#d1fae5;border-color:#10b981;"></span>Khớp giá trị x</span>
  `,
  engineJs: `
    function buildSteps() {
      showError('');
      const a = parseArrayInput($('inp-arr').value, 1, 12);
      const x = Number($('inp-x').value);
      if (!Number.isFinite(x)) throw new Error('Vui lòng nhập số x hợp lệ.');
      const mode = $('inp-mode').value;
      const out = [];
      const logs = ['Tìm x = ' + x + ' trong a = [' + a.join(', ') + ']'];

      if (mode === 'first') {
        const codeLines = [
          'vi_tri = -1',
          'for i in range(len(a)):',
          '    if a[i] == x and vi_tri == -1:',
          '        vi_tri = i',
          'print(vi_tri)',
        ];
        let viTri = -1;
        const foundCls = () => (viTri >= 0 ? { [viTri]: 'found' } : {});
        out.push({
          arr: a.slice(),
          classes: {},
          ptrs: {},
          vars: [['x', x], ['vi_tri', viTri]],
          explain: 'Khởi tạo vi_tri = -1 (đánh dấu chưa tìm thấy).',
          codeLines,
          line: 0,
          logs: logs.slice(),
        });
        for (let i = 0; i < a.length; i++) {
          const cls = foundCls();
          cls[i] = 'compare';
          out.push({
            arr: a.slice(),
            classes: cls,
            ptrs: { [i]: [{ label: 'i', color: 'amber' }] },
            vars: [['i', i], ['a[i]', a[i]], ['x', x], ['vi_tri', viTri]],
            explain: 'Kiểm tra i = ' + i + ': a[' + i + '] = ' + a[i] + ', vi_tri = ' + viTri + '.',
            codeLines,
            line: 2,
            logs: logs.slice(),
          });
          if (a[i] === x && viTri === -1) {
            viTri = i;
            logs.push('Gặp lần đầu tại chỉ số ' + i + ' -> vi_tri = ' + i);
            out.push({
              arr: a.slice(),
              classes: { [i]: 'found' },
              ptrs: { [i]: [{ label: 'vi_tri', color: 'green' }] },
              vars: [['i', i], ['vi_tri', viTri]],
              explain: 'Ghi nhận vi_tri = ' + i + '. Các lần gặp sau (nếu có) sẽ bỏ qua vì vi_tri != -1.',
              codeLines,
              line: 3,
              logs: logs.slice(),
            });
          }
        }
        logs.push('Kết quả in ra: ' + viTri);
        out.push({
          arr: a.slice(),
          classes: foundCls(),
          ptrs: viTri >= 0 ? { [viTri]: [{ label: 'kq=' + viTri, color: 'green' }] } : {},
          vars: [['kết quả', viTri]],
          explain: viTri >= 0 ? 'Kết thúc duyệt mảng: chỉ số đầu tiên là ' + viTri + '.' : 'Không tìm thấy ' + x + ' trong mảng, in -1.',
          codeLines,
          line: 4,
          logs: logs.slice(),
        });
        return out;
      }

      if (mode === 'all') {
        const codeLines = [
          'ket_qua = []',
          'for i in range(len(a)):',
          '    if a[i] == x:',
          '        ket_qua.append(i)',
          'print(ket_qua)',
        ];
        const kq = [];
        const makeCls = () => {
          const cls = {};
          kq.forEach((idx) => { cls[idx] = 'found'; });
          return cls;
        };
        out.push({
          arr: a.slice(),
          classes: {},
          ptrs: {},
          vars: [['x', x], ['ket_qua', '[]']],
          explain: 'Tạo danh sách rỗng ket_qua = [] để lưu mọi chỉ số bằng x.',
          codeLines,
          line: 0,
          logs: logs.slice(),
        });
        for (let i = 0; i < a.length; i++) {
          const cls = makeCls();
          cls[i] = 'compare';
          out.push({
            arr: a.slice(),
            classes: cls,
            ptrs: { [i]: [{ label: 'i', color: 'amber' }] },
            vars: [['i', i], ['a[i]', a[i]], ['x', x], ['ket_qua', '[' + kq.join(', ') + ']']],
            explain: 'Kiểm tra a[' + i + '] (' + a[i] + ') == ' + x + '.',
            codeLines,
            line: 2,
            logs: logs.slice(),
          });
          if (a[i] === x) {
            kq.push(i);
            logs.push('a[' + i + '] == ' + x + ' -> thêm ' + i + ' vào ket_qua');
            out.push({
              arr: a.slice(),
              classes: makeCls(),
              ptrs: { [i]: [{ label: 'append(' + i + ')', color: 'green' }] },
              vars: [['i', i], ['ket_qua', '[' + kq.join(', ') + ']']],
              explain: 'Khớp! Thêm chỉ số i = ' + i + ' vào danh sách ket_qua.',
              codeLines,
              line: 3,
              logs: logs.slice(),
            });
          }
        }
        logs.push('Kết quả in ra: [' + kq.join(', ') + ']');
        out.push({
          arr: a.slice(),
          classes: makeCls(),
          ptrs: {},
          vars: [['ket_qua', '[' + kq.join(', ') + ']']],
          explain: 'Duyệt xong toàn bộ mảng, danh sách chỉ số là [' + kq.join(', ') + '].',
          codeLines,
          line: 4,
          logs: logs.slice(),
        });
        return out;
      }

      const codeLines = [
        'vi_tri = -1',
        'for i in range(len(a)):',
        '    if a[i] == x:',
        '        vi_tri = i',
        'print(vi_tri)',
      ];
      let viTri = -1;
      out.push({
        arr: a.slice(),
        classes: {},
        ptrs: {},
        vars: [['x', x], ['vi_tri', viTri]],
        explain: 'Khởi tạo vi_tri = -1. Mỗi lần gặp x sẽ ghi đè bằng chỉ số mới nhất.',
        codeLines,
        line: 0,
        logs: logs.slice(),
      });
      for (let i = 0; i < a.length; i++) {
        const cls = viTri >= 0 ? { [viTri]: 'found' } : {};
        cls[i] = 'compare';
        out.push({
          arr: a.slice(),
          classes: cls,
          ptrs: { [i]: [{ label: 'i', color: 'amber' }] },
          vars: [['i', i], ['a[i]', a[i]], ['x', x], ['vi_tri', viTri]],
          explain: 'Kiểm tra a[' + i + '] (' + a[i] + ') == ' + x + '.',
          codeLines,
          line: 2,
          logs: logs.slice(),
        });
        if (a[i] === x) {
          viTri = i;
          logs.push('a[' + i + '] == ' + x + ' -> cập nhật vi_tri = ' + i);
          out.push({
            arr: a.slice(),
            classes: { [i]: 'found' },
            ptrs: { [i]: [{ label: 'vi_tri=' + i, color: 'green' }] },
            vars: [['i', i], ['vi_tri', viTri]],
            explain: 'Cập nhật vi_tri = ' + i + ' (ghi đè giá trị cũ nếu có).',
            codeLines,
            line: 3,
            logs: logs.slice(),
          });
        }
      }
      logs.push('Kết quả in ra: ' + viTri);
      out.push({
        arr: a.slice(),
        classes: viTri >= 0 ? { [viTri]: 'found' } : {},
        ptrs: viTri >= 0 ? { [viTri]: [{ label: 'cuối=' + viTri, color: 'green' }] } : {},
        vars: [['kết quả', viTri]],
        explain: viTri >= 0 ? 'Chỉ số cuối cùng của ' + x + ' là ' + viTri + '.' : 'Không tìm thấy ' + x + ', in -1.',
        codeLines,
        line: 4,
        logs: logs.slice(),
      });
      return out;
    }

    $('btn-apply').addEventListener('click', () => {
      try { setSteps(buildSteps()); } catch (e) { showError(e.message); }
    });
    $('btn-random').addEventListener('click', () => {
      const len = 5 + Math.floor(Math.random() * 4);
      const vals = Array.from({ length: len }, () => 1 + Math.floor(Math.random() * 9));
      $('inp-arr').value = vals.join(', ');
      $('inp-x').value = String(vals[Math.floor(Math.random() * len)]);
      setSteps(buildSteps());
    });
    $('inp-mode').addEventListener('change', () => {
      try { setSteps(buildSteps()); } catch (e) { showError(e.message); }
    });
    setSteps(buildSteps());
  `,
});

const binarySearchHtml = buildVisualizerHtml({
  heading: 'Tìm kiếm nhị phân (Binary Search)',
  subtitle: 'Chia đôi phạm vi [trai..phai] trên mảng đã sắp xếp tăng dần để tìm chỉ số của x.',
  controlsHtml: `
    <div class="field grow">
      <label for="inp-arr">Mảng tăng dần a (tự sắp xếp nếu chưa tăng)</label>
      <input type="text" id="inp-arr" value="2, 4, 6, 8, 10, 12, 14" />
    </div>
    <div class="field" style="min-width:96px;max-width:120px;">
      <label for="inp-x">Giá trị x</label>
      <input type="number" id="inp-x" value="10" />
    </div>
  `,
  legendHtml: `
    <span class="legend-item"><span class="dot" style="background:#ede9fe;border-color:#7c3aed;"></span>Phần tử giữa a[giua]</span>
    <span class="legend-item"><span class="dot" style="background:#d1fae5;border-color:#10b981;"></span>Tìm thấy x</span>
    <span class="legend-item"><span class="dot" style="background:#e2e8f0;opacity:0.45;"></span>Ngoài đoạn [trai..phai]</span>
  `,
  engineJs: `
    function buildSteps() {
      showError('');
      const raw = parseArrayInput($('inp-arr').value, 1, 14);
      const a = raw.slice().sort((u, v) => u - v);
      if (a.join(',') !== raw.join(',')) {
        $('inp-arr').value = a.join(', ');
      }
      const x = Number($('inp-x').value);
      if (!Number.isFinite(x)) throw new Error('Vui lòng nhập số x hợp lệ.');

      const codeLines = [
        'trai, phai = 0, len(a) - 1',
        'vi_tri = -1',
        'while trai <= phai:',
        '    giua = (trai + phai) // 2',
        '    if a[giua] == x:',
        '        vi_tri = giua; break',
        '    if a[giua] < x:',
        '        trai = giua + 1',
        '    else:',
        '        phai = giua - 1',
        'print(vi_tri)',
      ];
      const out = [];
      let trai = 0;
      let phai = a.length - 1;
      let viTri = -1;
      const logs = ['Mảng tăng dần a = [' + a.join(', ') + '], tìm x = ' + x];

      const ptrsRange = (l, r, m) => {
        const p = {};
        const add = (idx, label, color) => {
          if (idx < 0 || idx >= a.length) return;
          if (!p[idx]) p[idx] = [];
          p[idx].push({ label, color });
        };
        add(l, 'trai', 'blue');
        if (m !== undefined) add(m, 'giua', 'purple');
        add(r, 'phai', 'amber');
        return p;
      };

      out.push({
        arr: a.slice(),
        classes: {},
        ptrs: ptrsRange(trai, phai),
        vars: [['trai', trai], ['phai', phai], ['x', x], ['vi_tri', viTri]],
        explain: 'Khởi tạo phạm vi tìm kiếm từ 0 đến ' + (a.length - 1) + '.',
        codeLines,
        line: 0,
        logs: logs.slice(),
      });

      while (trai <= phai) {
        const giua = Math.floor((trai + phai) / 2);
        const lSnap = trai;
        const rSnap = phai;
        out.push({
          arr: a.slice(),
          classes: { [giua]: 'pivot' },
          dimmed: (idx) => idx < lSnap || idx > rSnap,
          ptrs: ptrsRange(lSnap, rSnap, giua),
          vars: [['trai', lSnap], ['phai', rSnap], ['giua', giua], ['a[giua]', a[giua]], ['x', x]],
          explain: 'Tính giua = (' + lSnap + ' + ' + rSnap + ') // 2 = ' + giua + ', có a[giua] = ' + a[giua] + '.',
          codeLines,
          line: 3,
          logs: logs.slice(),
        });

        if (a[giua] === x) {
          viTri = giua;
          logs.push('giua = ' + giua + ': a[' + giua + '] == ' + x + ' -> tìm thấy!');
          out.push({
            arr: a.slice(),
            classes: { [giua]: 'found' },
            dimmed: (idx) => idx < lSnap || idx > rSnap,
            ptrs: { [giua]: [{ label: 'tìm thấy', color: 'green' }] },
            vars: [['giua', giua], ['a[giua]', a[giua]], ['vi_tri', viTri]],
            explain: 'a[' + giua + '] == ' + x + ' nên đặt vi_tri = ' + giua + ' và dừng vòng lặp!',
            codeLines,
            line: 5,
            logs: logs.slice(),
          });
          break;
        }

        if (a[giua] < x) {
          logs.push('giua = ' + giua + ': ' + a[giua] + ' < ' + x + ' -> xét nửa phải [' + (giua + 1) + '..' + rSnap + ']');
          trai = giua + 1;
          out.push({
            arr: a.slice(),
            classes: {},
            dimmed: (idx) => idx < trai || idx > rSnap,
            ptrs: ptrsRange(trai, rSnap),
            vars: [['trai mới', trai], ['phai', rSnap], ['x', x]],
            explain: 'Vì ' + a[giua] + ' < ' + x + ', bỏ nửa trái và đặt trai = giua + 1 = ' + trai + '.',
            codeLines,
            line: 7,
            logs: logs.slice(),
          });
        } else {
          logs.push('giua = ' + giua + ': ' + a[giua] + ' > ' + x + ' -> xét nửa trái [' + lSnap + '..' + (giua - 1) + ']');
          phai = giua - 1;
          out.push({
            arr: a.slice(),
            classes: {},
            dimmed: (idx) => idx < lSnap || idx > phai,
            ptrs: ptrsRange(lSnap, phai),
            vars: [['trai', lSnap], ['phai mới', phai], ['x', x]],
            explain: 'Vì ' + a[giua] + ' > ' + x + ', bỏ nửa phải và đặt phai = giua - 1 = ' + phai + '.',
            codeLines,
            line: 9,
            logs: logs.slice(),
          });
        }
      }

      if (viTri === -1) {
        logs.push('trai (' + trai + ') > phai (' + phai + ') -> không tìm thấy (-1)');
      }
      out.push({
        arr: a.slice(),
        classes: viTri >= 0 ? { [viTri]: 'found' } : {},
        ptrs: viTri >= 0 ? { [viTri]: [{ label: 'kq=' + viTri, color: 'green' }] } : {},
        vars: [['kết quả', viTri]],
        explain: viTri >= 0 ? 'In ra chỉ số tìm được: ' + viTri + '.' : 'Phạm vi rỗng (trai > phai), in ra -1.',
        codeLines,
        line: 10,
        logs: logs.slice(),
      });
      return out;
    }

    $('btn-apply').addEventListener('click', () => {
      try { setSteps(buildSteps()); } catch (e) { showError(e.message); }
    });
    $('btn-random').addEventListener('click', () => {
      const len = 6 + Math.floor(Math.random() * 4);
      const set = new Set();
      while (set.size < len) set.add(1 + Math.floor(Math.random() * 25));
      const vals = Array.from(set).sort((u, v) => u - v);
      $('inp-arr').value = vals.join(', ');
      $('inp-x').value = String(vals[Math.floor(Math.random() * len)]);
      setSteps(buildSteps());
    });
    setSteps(buildSteps());
  `,
});

/** Trả về danh sách 5 mô phỏng thuật toán luồng chạy chuẩn bị sẵn cho thư viện. */
export function buildAlgorithmsLibrary() {
  return [
    {
      title: 'Sắp xếp nổi bọt (Bubble Sort)',
      topic: 'Sắp xếp',
      description: 'Mô phỏng từng bước so sánh cặp liền kề kq[j] và kq[j+1], đẩy phần tử lớn nhất về cuối sau mỗi lượt (kèm highlight dòng Python).',
      fileName: 'bubble-sort.html',
      htmlContent: bubbleSortHtml,
    },
    {
      title: 'Sắp xếp chọn (Selection Sort)',
      topic: 'Sắp xếp',
      description: 'Mô phỏng từng lượt chọn chỉ số min_idx/max_idx trong đoạn chưa sắp xếp và đổi chỗ về đầu đoạn theo code Python chuẩn.',
      fileName: 'selection-sort.html',
      htmlContent: selectionSortHtml,
    },
    {
      title: 'Sắp xếp đổi chỗ trực tiếp (Interchange Sort)',
      topic: 'Sắp xếp',
      description: 'Mô phỏng thuật toán sắp xếp bằng hai vòng lặp for và biến tạm tam (Bài 8 & 9 Tin học 11) theo từng bước tăng dần hoặc giảm dần.',
      fileName: 'interchange-sort.html',
      htmlContent: interchangeSortHtml,
    },
    {
      title: 'Tìm kiếm tuần tự trong mảng (Linear Search)',
      topic: 'Tìm kiếm',
      description: 'Mô phỏng luồng duyệt mảng từ trái sang phải theo 3 dạng bài Tin học 11: tìm lần đầu tiên, tất cả vị trí hoặc lần cuối cùng.',
      fileName: 'linear-search.html',
      htmlContent: linearSearchHtml,
    },
    {
      title: 'Tìm kiếm nhị phân (Binary Search)',
      topic: 'Tìm kiếm',
      description: 'Mô phỏng luồng chia đôi phạm vi [trai..phai], tính chỉ số giữa giua và thu hẹp nửa tìm kiếm trên mảng đã sắp xếp tăng dần.',
      fileName: 'binary-search.html',
      htmlContent: binarySearchHtml,
    },
  ];
}
