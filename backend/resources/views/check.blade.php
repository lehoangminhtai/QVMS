<!DOCTYPE html>
<html lang="vi">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Check — File Browser</title>
    <style>
        :root {
            --bg: #1e1e1e;
            --panel: #252526;
            --panel-2: #2d2d30;
            --border: #3c3c3c;
            --text: #d4d4d4;
            --muted: #8a8a8a;
            --accent: #0e639c;
            --accent-hover: #1177bb;
            --dir: #dcb67a;
            --file: #9cdcfe;
            --active: #094771;
            --ok: #4ec9b0;
            --err: #f48771;
        }
        * { box-sizing: border-box; }
        html, body { height: 100%; margin: 0; }
        body {
            font-family: "Segoe UI", Tahoma, sans-serif;
            font-size: 13px;
            color: var(--text);
            background: var(--bg);
            display: flex;
            flex-direction: column;
            height: 100vh;
            overflow: hidden;
        }
        header {
            display: flex;
            align-items: center;
            gap: 12px;
            padding: 8px 14px;
            background: var(--panel-2);
            border-bottom: 1px solid var(--border);
            flex: 0 0 auto;
        }
        header h1 { font-size: 14px; margin: 0; font-weight: 600; }
        header .warn {
            font-size: 11px;
            color: var(--err);
            margin-left: auto;
        }
        header .navlink {
            font-size: 12px;
            color: var(--file);
            text-decoration: none;
            border: 1px solid var(--border);
            border-radius: 3px;
            padding: 4px 10px;
        }
        header .navlink:hover { background: var(--accent); color: #fff; }
        .layout { display: flex; flex: 1 1 auto; min-height: 0; }

        /* ---- Sidebar tree ---- */
        aside {
            width: 320px;
            min-width: 180px;
            max-width: 60%;
            background: var(--panel);
            border-right: 1px solid var(--border);
            overflow: auto;
            resize: horizontal;
            flex: 0 0 auto;
        }
        .tree-title {
            padding: 8px 12px;
            font-size: 11px;
            text-transform: uppercase;
            letter-spacing: .5px;
            color: var(--muted);
            position: sticky;
            top: 0;
            background: var(--panel);
        }
        .tree-hint {
            display: block;
            text-transform: none;
            letter-spacing: 0;
            font-size: 10px;
            color: var(--muted);
            opacity: .8;
            margin-top: 3px;
        }
        ul.tree, ul.tree ul { list-style: none; margin: 0; padding: 0; }
        ul.tree ul { padding-left: 14px; }
        .row {
            display: flex;
            align-items: center;
            gap: 4px;
            padding: 2px 8px;
            cursor: pointer;
            white-space: nowrap;
            user-select: none;
        }
        .row:hover { background: var(--panel-2); }
        .row.active { background: var(--active); }
        .caret {
            display: inline-block;
            width: 12px;
            text-align: center;
            color: var(--muted);
            transition: transform .1s;
        }
        .row.open > .caret { transform: rotate(90deg); }
        .name.dir { color: var(--dir); }
        .name.file { color: var(--file); }
        .children.hidden { display: none; }
        .loading { color: var(--muted); font-style: italic; padding: 2px 8px; }

        /* ---- Editor ---- */
        main { flex: 1 1 auto; display: flex; flex-direction: column; min-width: 0; }
        .editor-head {
            display: flex;
            align-items: center;
            gap: 12px;
            padding: 8px 14px;
            background: var(--panel-2);
            border-bottom: 1px solid var(--border);
            flex: 0 0 auto;
        }
        .filepath { font-family: Consolas, monospace; font-size: 12px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .filepath b { color: var(--text); }
        .spacer { flex: 1 1 auto; }
        .status { font-size: 12px; }
        .status.ok { color: var(--ok); }
        .status.err { color: var(--err); }
        button {
            background: var(--accent);
            color: #fff;
            border: none;
            padding: 6px 16px;
            border-radius: 3px;
            cursor: pointer;
            font-size: 13px;
        }
        button:hover:not(:disabled) { background: var(--accent-hover); }
        button:disabled { opacity: .5; cursor: default; }
        button.ghost { background: transparent; border: 1px solid var(--border); color: var(--text); }
        button.ghost:hover:not(:disabled) { background: var(--panel); border-color: var(--accent); }
        .editor-body { position: relative; flex: 1 1 auto; min-height: 0; }
        .editor-wrap { position: absolute; inset: 0; overflow: hidden; }
        #monacoContainer { position: absolute; inset: 0; width: 100%; height: 100%; }
        /* Fallback — chỉ hiện khi CDN Monaco không tải được (offline mạng ngoài). */
        #fallbackEditor {
            display: none;
            position: absolute;
            inset: 0;
            width: 100%;
            height: 100%;
            margin: 0;
            border: 0;
            padding: 12px 14px;
            font-family: Consolas, "Courier New", monospace;
            font-size: 13px;
            line-height: 1.5;
            tab-size: 4;
            resize: none;
            outline: none;
            background: var(--bg);
            color: var(--text);
        }

        .placeholder {
            position: absolute;
            inset: 0;
            display: flex;
            align-items: center;
            justify-content: center;
            color: var(--muted);
            text-align: center;
            padding: 24px;
            background: var(--bg);
            z-index: 3;
        }

        /* ---- Context menu (chuột phải) ---- */
        .ctxmenu {
            position: fixed;
            z-index: 1000;
            min-width: 170px;
            background: var(--panel-2);
            border: 1px solid var(--border);
            border-radius: 4px;
            box-shadow: 0 4px 16px rgba(0,0,0,.5);
            padding: 4px 0;
            font-size: 13px;
        }
        .ctxmenu.hidden { display: none; }
        .ctxmenu .ci {
            padding: 6px 14px;
            cursor: pointer;
            white-space: nowrap;
            display: flex;
            gap: 8px;
            align-items: center;
        }
        .ctxmenu .ci:hover { background: var(--accent); color: #fff; }
        .ctxmenu .ci-info {
            padding: 4px 14px 6px;
            color: var(--muted);
            font-size: 11px;
            border-bottom: 1px solid var(--border);
            margin-bottom: 4px;
            max-width: 260px;
            overflow: hidden;
            text-overflow: ellipsis;
        }

        /* ---- Download timer (đếm giờ tiến) ---- */
        .dltimer {
            position: fixed;
            right: 16px;
            bottom: 16px;
            z-index: 1100;
            background: var(--panel-2);
            border: 1px solid var(--border);
            border-left: 3px solid var(--accent);
            border-radius: 4px;
            padding: 8px 14px;
            font-size: 13px;
            box-shadow: 0 4px 16px rgba(0,0,0,.5);
            font-variant-numeric: tabular-nums;
        }
        .dltimer.hidden { display: none; }
        .dltimer.done { border-left-color: var(--ok); color: var(--ok); }
    </style>
    <script>window.__monacoFailed = false;</script>
    <script src="https://cdn.jsdelivr.net/npm/monaco-editor@0.52.2/min/vs/loader.js" onerror="window.__monacoFailed = true"></script>
</head>
<body>
    <header>
        <h1>🗂️ Check</h1>
        <span class="filepath" id="rootPath">…</span>
        <a class="navlink" id="dbLink" href="#">🗄️ Database</a>
        <span class="warn">⚠ Dev tool — đọc/ghi file, không auth</span>
    </header>

    <div class="layout">
        <aside>
            <div class="tree-title">Cây thư mục
                <span class="tree-hint">chuột phải để tải file / thư mục (.zip)</span>
            </div>
            <ul class="tree" id="tree"></ul>
        </aside>

        <main>
            <div class="editor-head">
                <span class="filepath" id="curPath"><span>Chưa chọn file</span></span>
                <span class="spacer"></span>
                <span class="status" id="status"></span>
                <button class="ghost" id="dlBtn" disabled title="Tải file đang mở về máy">⬇ Tải</button>
                <button id="saveBtn" disabled>💾 Lưu (Ctrl+S)</button>
            </div>
            <div class="editor-body">
                <div class="editor-wrap">
                    <div id="monacoContainer"></div>
                    <textarea id="fallbackEditor" spellcheck="false" wrap="off" disabled></textarea>
                </div>
                <div class="placeholder" id="placeholder">Chọn một file bên trái để xem &amp; sửa.</div>
            </div>
        </main>
    </div>

    <div class="ctxmenu hidden" id="ctxmenu"></div>
    <div class="dltimer hidden" id="dltimer"></div>

@verbatim
    <script>
    (function () {
        // Base URL = đường dẫn hiện tại (đã bỏ query) → mọi request C&M đi cùng dispatcher.
        const BASE = window.location.pathname;
        function api(method, params) {
            const q = new URLSearchParams(Object.assign({ c: 'Check', m: method }, params || {}));
            return BASE + '?' + q.toString();
        }

        const treeEl   = document.getElementById('tree');
        const monacoContainer = document.getElementById('monacoContainer');
        const fallbackEl = document.getElementById('fallbackEditor');
        const saveBtn   = document.getElementById('saveBtn');
        const statusEl  = document.getElementById('status');
        const curPathEl = document.getElementById('curPath');
        const phEl      = document.getElementById('placeholder');
        const rootPathEl = document.getElementById('rootPath');
        const ctxEl     = document.getElementById('ctxmenu');
        const dlEl      = document.getElementById('dltimer');
        const dlBtn     = document.getElementById('dlBtn');

        let currentPath = null;   // path file đang MỞ ĐƯỢC trong editor (null nếu nhị phân/quá lớn)
        // File đang chọn ở cây — kể cả loại không mở được. Tách riêng khỏi currentPath
        // vì file nhị phân / > 2 MB không sửa được nhưng vẫn TẢI được (và hay cần tải nhất).
        let selectedPath = null;
        let dirty       = false;  // đã sửa chưa lưu?
        let activeRow   = null;

        function setStatus(msg, kind) {
            statusEl.textContent = msg || '';
            statusEl.className = 'status' + (kind ? ' ' + kind : '');
        }

        function markDirty(on) {
            dirty = on;
            saveBtn.disabled = !(on && currentPath);
        }

        function esc(s) {
            return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        }

        // ---- Editor: Monaco (lõi VSCode, qua CDN) — có fallback textarea nếu CDN chặn ----
        const LANG_MAP = {
            php: 'php', blade: 'php', js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
            ts: 'typescript', tsx: 'typescript', json: 'json', json5: 'json',
            html: 'html', htm: 'html', xml: 'xml', vue: 'html',
            css: 'css', scss: 'scss', less: 'less',
            md: 'markdown', markdown: 'markdown',
            yml: 'yaml', yaml: 'yaml',
            sh: 'shell', bash: 'shell', zsh: 'shell',
            sql: 'sql', py: 'python', rb: 'ruby', java: 'java',
            c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp', hpp: 'cpp',
            cs: 'csharp', go: 'go', rs: 'rust', swift: 'swift', kt: 'kotlin', dart: 'dart',
            ini: 'ini', toml: 'ini', conf: 'ini', properties: 'ini', dockerfile: 'dockerfile',
        };
        function languageFor(path) {
            const base = path.split('/').pop() || '';
            if (/^\.?env(\.|$)/i.test(base)) return 'ini';
            if (/^dockerfile$/i.test(base)) return 'dockerfile';
            const parts = base.toLowerCase().split('.');
            const ext = parts.length > 1 ? parts.pop() : '';
            return LANG_MAP[ext] || 'plaintext';
        }

        let monacoEditor  = null;   // instance monaco.editor.IStandaloneCodeEditor, null nếu dùng fallback
        let useFallback   = false;  // true nếu CDN Monaco không tải được
        let suppressChange = false; // true trong lúc set nội dung bằng code (mở file) — tránh tự đánh dấu dirty

        // Editor báo nội dung đổi → đánh dấu chưa lưu. Khai báo MỘT chỗ duy nhất ở
        // đây: gán trước dòng `let` này sẽ vướng temporal dead zone và chết cả script.
        function onChangeCb() { if (currentPath) markDirty(true); }

        function editorGetValue() { return useFallback ? fallbackEl.value : (monacoEditor ? monacoEditor.getValue() : ''); }
        function editorSetValue(v) {
            suppressChange = true;
            if (useFallback) fallbackEl.value = v; else if (monacoEditor) monacoEditor.setValue(v);
            suppressChange = false;
        }
        function editorSetReadOnly(ro) {
            if (useFallback) fallbackEl.disabled = ro; else if (monacoEditor) monacoEditor.updateOptions({ readOnly: ro });
        }
        function editorSetLanguage(path) {
            if (!useFallback && monacoEditor) monaco.editor.setModelLanguage(monacoEditor.getModel(), languageFor(path));
        }
        function editorFocus() { if (useFallback) fallbackEl.focus(); else if (monacoEditor) monacoEditor.focus(); }
        function editorResetScroll() { if (!useFallback && monacoEditor) monacoEditor.setScrollPosition({ scrollTop: 0, scrollLeft: 0 }); }

        function activateFallback() {
            useFallback = true;
            monacoContainer.style.display = 'none';
            fallbackEl.style.display = 'block';
            fallbackEl.addEventListener('input', function () { if (!suppressChange) onChangeCb(); });
            // Tab trong textarea → chèn tab thật thay vì nhảy focus (Monaco tự làm việc này).
            fallbackEl.addEventListener('keydown', function (e) {
                if (e.key === 'Tab') {
                    e.preventDefault();
                    const s = this.selectionStart, en = this.selectionEnd;
                    this.value = this.value.slice(0, s) + '\t' + this.value.slice(en);
                    this.selectionStart = this.selectionEnd = s + 1;
                    if (!suppressChange) onChangeCb();
                }
            });
            setStatus('⚠ Không tải được Monaco Editor (kiểm tra mạng ra ngoài) — đang dùng chế độ soạn thảo đơn giản.', 'err');
        }

        // Gọi cb() khi editor đã sẵn sàng (Monaco tải xong, hoặc đã rơi về fallback).
        function initEditor(cb) {
            if (window.__monacoFailed || typeof require === 'undefined') { activateFallback(); cb(); return; }

            const timeout = setTimeout(function () { activateFallback(); cb(); }, 8000);
            try {
                require.config({ paths: { vs: 'https://cdn.jsdelivr.net/npm/monaco-editor@0.52.2/min/vs' } });
                require(['vs/editor/editor.main'], function () {
                    clearTimeout(timeout);
                    monacoEditor = monaco.editor.create(monacoContainer, {
                        value: '',
                        language: 'plaintext',
                        theme: 'vs-dark',
                        automaticLayout: true,
                        fontFamily: 'Consolas, "Courier New", monospace',
                        fontSize: 13,
                        tabSize: 4,
                        minimap: { enabled: true },
                        scrollBeyondLastLine: false,
                        readOnly: true,
                    });
                    monacoEditor.onDidChangeModelContent(function () { if (!suppressChange) onChangeCb(); });
                    monacoEditor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, function () { save(); });
                    cb();
                }, function () { clearTimeout(timeout); activateFallback(); cb(); });
            } catch (e) {
                clearTimeout(timeout);
                activateFallback();
                cb();
            }
        }

        // ---- Tree ----
        async function loadDir(path, containerUl) {
            containerUl.innerHTML = '<li class="loading">đang tải…</li>';
            try {
                const res = await fetch(api('tree', { path: path }));
                const data = await res.json();
                if (!data.success) { containerUl.innerHTML = '<li class="loading">Lỗi: ' + (data.message || '?') + '</li>'; return; }
                containerUl.innerHTML = '';
                if (!data.entries.length) { containerUl.innerHTML = '<li class="loading">(rỗng)</li>'; return; }
                for (const e of data.entries) containerUl.appendChild(makeNode(e));
            } catch (err) {
                containerUl.innerHTML = '<li class="loading">Lỗi mạng</li>';
            }
        }

        function makeNode(entry) {
            const li = document.createElement('li');
            const row = document.createElement('div');
            row.className = 'row';

            const caret = document.createElement('span');
            caret.className = 'caret';
            caret.textContent = entry.type === 'dir' ? '▶' : '';

            const name = document.createElement('span');
            name.className = 'name ' + entry.type;
            name.textContent = (entry.type === 'dir' ? '📁 ' : '📄 ') + entry.name;

            row.appendChild(caret);
            row.appendChild(name);
            li.appendChild(row);

            if (entry.type === 'dir') {
                const childUl = document.createElement('ul');
                childUl.className = 'children hidden';
                li.appendChild(childUl);
                let loaded = false;
                row.addEventListener('click', function () {
                    const isHidden = childUl.classList.toggle('hidden');
                    row.classList.toggle('open', !isHidden);
                    if (!loaded && !isHidden) { loaded = true; loadDir(entry.path, childUl); }
                });
            } else {
                row.addEventListener('click', function () { openFile(entry.path, row); });
            }
            row.addEventListener('contextmenu', function (e) { showCtx(e, entry); });
            return li;
        }

        // ---- Open file ----
        async function openFile(path, row) {
            if (dirty && !confirm('File hiện tại chưa lưu. Bỏ thay đổi và mở file khác?')) return;

            if (activeRow) activeRow.classList.remove('active');
            row.classList.add('active');
            activeRow = row;

            setStatus('đang mở…');
            try {
                const res = await fetch(api('file', { path: path }));
                const data = await res.json();
                if (!data.success) { setStatus(data.message || 'Lỗi', 'err'); return; }

                curPathEl.innerHTML = '<b>' + path + '</b>';

                // Chọn được file là tải được — không phụ thuộc mở/sửa được hay không.
                selectedPath = path;
                dlBtn.disabled = false;

                if (!data.editable) {
                    editorSetValue('');
                    editorSetReadOnly(true);
                    phEl.style.display = 'flex';
                    phEl.textContent = (data.reason || 'Không thể mở file này.') + ' — vẫn tải về được bằng nút ⬇ Tải.';
                    currentPath = null;
                    markDirty(false);
                    setStatus('', '');
                    return;
                }

                phEl.style.display = 'none';
                editorSetReadOnly(false);
                editorSetLanguage(path);
                editorSetValue(data.content || '');
                currentPath = path;
                editorResetScroll();
                markDirty(false);
                setStatus((data.writable ? '' : '🔒 read-only · ') + (data.size != null ? data.size + ' bytes' : '') + (data.modified ? ' · sửa ' + data.modified : ''));
            } catch (err) {
                setStatus('Lỗi mạng', 'err');
            }
        }

        // ---- Save ----
        async function save() {
            if (!currentPath || !dirty) return;
            saveBtn.disabled = true;
            setStatus('đang lưu…');
            try {
                const res = await fetch(api('save'), {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                    body: JSON.stringify({ path: currentPath, content: editorGetValue() })
                });
                const data = await res.json();
                if (data.success) {
                    markDirty(false);
                    setStatus('✔ ' + (data.message || 'Đã lưu') + (data.modified ? ' · ' + data.modified : ''), 'ok');
                } else {
                    setStatus('✖ ' + (data.message || 'Lưu thất bại'), 'err');
                    saveBtn.disabled = false;
                }
            } catch (err) {
                setStatus('✖ Lỗi mạng khi lưu', 'err');
                saveBtn.disabled = false;
            }
        }

        // ---- Context menu + Download ----
        let dlTick = null, dlPoll = null, dlStart = 0;
        function fmtSec(ms) { return (ms / 1000).toFixed(1) + 's'; }

        function triggerDownload(path) {
            stopDlTimer(true); // dẹp phiên cũ nếu còn

            // Token duy nhất để nhận biết đúng response này đã bắt đầu về.
            const token = 'dl' + Date.now() + '_' + Math.random().toString(36).slice(2);
            dlStart = Date.now();
            dlEl.className = 'dltimer';
            dlEl.textContent = '⏳ Đang chuẩn bị… 0.0s';
            dlTick = setInterval(function () {
                dlEl.textContent = '⏳ Đang chuẩn bị… ' + fmtSec(Date.now() - dlStart);
            }, 100);

            // Tải bằng <a> native → stream thẳng ra đĩa, không ngốn RAM.
            const a = document.createElement('a');
            a.href = api('download', { path: path, dl: token });
            document.body.appendChild(a);
            a.click();
            a.remove();

            // Server đính cookie check_dl=token khi response bắt đầu (zip đã nén xong).
            dlPoll = setInterval(function () {
                if (document.cookie.indexOf('check_dl=' + token) !== -1) {
                    finishDlTimer();
                } else if (Date.now() - dlStart > 10 * 60 * 1000) {
                    stopDlTimer(true); // an toàn: quá 10 phút thì tự dẹp
                }
            }, 150);
        }

        function finishDlTimer() {
            const elapsed = Date.now() - dlStart;
            stopDlTimer(false);
            document.cookie = 'check_dl=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
            dlEl.className = 'dltimer done';
            dlEl.textContent = '✔ Bắt đầu tải · ' + fmtSec(elapsed);
            setTimeout(function () { dlEl.classList.add('hidden'); }, 2500);
        }

        function stopDlTimer(hide) {
            if (dlTick) { clearInterval(dlTick); dlTick = null; }
            if (dlPoll) { clearInterval(dlPoll); dlPoll = null; }
            if (hide) dlEl.classList.add('hidden');
        }

        function showCtx(e, entry) {
            e.preventDefault();
            const isDir = entry.type === 'dir';
            ctxEl.innerHTML =
                '<div class="ci-info">' + (isDir ? '📁 ' : '📄 ') + esc(entry.name) + '</div>' +
                '<div class="ci" data-act="dl">⬇ ' + (isDir ? 'Tải thư mục (.zip)' : 'Tải file') + '</div>';
            ctxEl.querySelector('[data-act="dl"]').addEventListener('click', function (ev) {
                ev.stopPropagation();
                hideCtx();
                triggerDownload(entry.path);
            });
            ctxEl.classList.remove('hidden');
            // Đặt vị trí, tránh tràn ra ngoài viewport.
            let x = e.clientX, y = e.clientY;
            const mw = ctxEl.offsetWidth, mh = ctxEl.offsetHeight;
            if (x + mw > window.innerWidth)  x = window.innerWidth  - mw - 4;
            if (y + mh > window.innerHeight) y = window.innerHeight - mh - 4;
            ctxEl.style.left = x + 'px';
            ctxEl.style.top  = y + 'px';
        }
        function hideCtx() { ctxEl.classList.add('hidden'); }

        document.addEventListener('click', hideCtx);
        document.addEventListener('scroll', hideCtx, true);
        window.addEventListener('resize', hideCtx);

        // ---- Events ----
        saveBtn.addEventListener('click', save);
        // Nút tải cho file đang chọn — cùng đường với chuột phải ở cây (mục 5.4).
        dlBtn.addEventListener('click', function () {
            if (selectedPath) triggerDownload(selectedPath);
        });
        document.addEventListener('keydown', function (e) {
            // Monaco tự bắt Ctrl+S khi đang focus trong nó (addCommand) — nghe thêm ở
            // document để Ctrl+S vẫn lưu được khi focus đang ở cây thư mục/nơi khác.
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
            if (e.key === 'Escape') hideCtx();
        });
        window.addEventListener('beforeunload', function (e) {
            if (dirty) { e.preventDefault(); e.returnValue = ''; }
        });

        // ---- Init: nạp editor rồi mới load cây thư mục ----
        initEditor(async function () {
            // Link sang UI database — cùng dispatcher, chỉ đổi controller.
            document.getElementById('dbLink').href =
                BASE + '?' + new URLSearchParams({ c: 'Db', m: 'index' }).toString();

            await loadDir('', treeEl);
            try {
                const res = await fetch(api('tree', { path: '' }));
                const d = await res.json();
                if (d.success) rootPathEl.textContent = '/' + (d.path || '');
            } catch (e) {}
        });
    })();
    </script>
@endverbatim
</body>
</html>
