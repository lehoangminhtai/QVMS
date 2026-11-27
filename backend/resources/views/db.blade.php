<!DOCTYPE html>
<html lang="vi">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Db — Database Viewer</title>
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
            --warn: #dcb67a;
            --danger: #a1260d;
            --danger-hover: #c42b0f;
            --edited: #6b5d1f;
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
        header .warn { font-size: 11px; color: var(--err); margin-left: auto; }
        header .navlink {
            font-size: 12px;
            color: var(--file);
            text-decoration: none;
            border: 1px solid var(--border);
            border-radius: 3px;
            padding: 4px 10px;
        }
        header .navlink:hover { background: var(--accent); color: #fff; }
        .conninfo { font-family: Consolas, monospace; font-size: 12px; color: var(--muted); }
        .conninfo b { color: var(--text); }

        .layout { display: flex; flex: 1 1 auto; min-height: 0; }

        /* ---- Sidebar: danh sách bảng ---- */
        aside {
            width: 300px;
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
            z-index: 2;
        }
        .tbl-filter {
            width: calc(100% - 16px);
            margin: 0 8px 8px;
            padding: 5px 8px;
            background: var(--bg);
            border: 1px solid var(--border);
            border-radius: 3px;
            color: var(--text);
            font-size: 12px;
        }
        ul.tables { list-style: none; margin: 0; padding: 0 0 16px; }
        ul.tables li {
            display: flex;
            align-items: baseline;
            gap: 6px;
            padding: 4px 12px;
            cursor: pointer;
            white-space: nowrap;
            user-select: none;
        }
        ul.tables li:hover { background: var(--panel-2); }
        ul.tables li.active { background: var(--active); }
        ul.tables .tname { color: var(--dir); overflow: hidden; text-overflow: ellipsis; }
        ul.tables .tmeta { margin-left: auto; color: var(--muted); font-size: 11px; }
        .loading { color: var(--muted); font-style: italic; padding: 6px 12px; }

        /* ---- Main ---- */
        main { flex: 1 1 auto; display: flex; flex-direction: column; min-width: 0; }
        .tabs {
            display: flex;
            gap: 2px;
            background: var(--panel-2);
            border-bottom: 1px solid var(--border);
            padding: 0 8px;
            flex: 0 0 auto;
        }
        .tab {
            padding: 8px 16px;
            cursor: pointer;
            color: var(--muted);
            border-bottom: 2px solid transparent;
            user-select: none;
        }
        .tab:hover { color: var(--text); }
        .tab.active { color: var(--text); border-bottom-color: var(--accent); background: var(--bg); }
        .tab.danger.active { border-bottom-color: var(--err); }

        .pane { flex: 1 1 auto; overflow: auto; display: none; padding: 0; min-height: 0; }
        .pane.active { display: flex; flex-direction: column; }

        .toolbar {
            display: flex;
            align-items: center;
            gap: 8px;
            flex-wrap: wrap;
            padding: 8px 12px;
            background: var(--panel-2);
            border-bottom: 1px solid var(--border);
            flex: 0 0 auto;
        }
        .toolbar .spacer { flex: 1 1 auto; }
        .pageinfo { color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }

        input[type=text], input[type=number], select, textarea {
            background: var(--bg);
            border: 1px solid var(--border);
            border-radius: 3px;
            color: var(--text);
            padding: 5px 8px;
            font-size: 12px;
            font-family: inherit;
        }
        input:focus, select:focus, textarea:focus { outline: 1px solid var(--accent); }
        button {
            background: var(--accent);
            color: #fff;
            border: none;
            padding: 6px 14px;
            border-radius: 3px;
            cursor: pointer;
            font-size: 12px;
        }
        button:hover:not(:disabled) { background: var(--accent-hover); }
        button:disabled { opacity: .5; cursor: default; }
        button.ghost { background: transparent; border: 1px solid var(--border); color: var(--text); }
        button.ghost:hover:not(:disabled) { background: var(--panel-2); }
        button.danger { background: var(--danger); }
        button.danger:hover:not(:disabled) { background: var(--danger-hover); }
        button.mini { padding: 1px 6px; font-size: 11px; line-height: 1.5; }

        /* ---- Lưới dữ liệu ---- */
        .gridwrap { flex: 1 1 auto; overflow: auto; min-height: 0; }
        table.grid {
            border-collapse: collapse;
            font-family: Consolas, "Courier New", monospace;
            font-size: 12px;
            white-space: nowrap;
        }
        table.grid th, table.grid td {
            border: 1px solid var(--border);
            padding: 4px 10px;
            text-align: left;
            max-width: 420px;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        table.grid th {
            background: var(--panel-2);
            position: sticky;
            top: 0;
            z-index: 1;
            cursor: pointer;
            user-select: none;
            color: var(--file);
        }
        table.grid th:hover { background: var(--active); }
        table.grid th .ctype { color: var(--muted); font-weight: normal; font-size: 11px; }
        table.grid tbody tr:nth-child(even) { background: rgba(255,255,255,.02); }
        table.grid tbody tr:hover { background: var(--panel-2); }
        td .null { color: var(--muted); font-style: italic; }
        .empty { padding: 24px; color: var(--muted); text-align: center; }

        /* ---- Sửa dữ liệu trên lưới ---- */
        td.editable { cursor: cell; }
        td.editable:hover { outline: 1px dashed var(--accent); outline-offset: -1px; }
        td.edited { background: var(--edited) !important; }
        td.failed { background: #5a1d1d !important; }
        td.locked { color: var(--muted); }
        th.actcol, td.actcol { width: 1%; white-space: nowrap; padding: 2px 4px; cursor: default; }
        th.actcol:hover { background: var(--panel-2); }
        th.derived { color: var(--warn); }
        .lockbtn {
            background: none; border: none; color: var(--warn);
            cursor: pointer; padding: 0 2px; font-size: 11px;
        }
        .celledit { display: flex; align-items: center; gap: 6px; }
        .celledit input[type=text] { width: 220px; padding: 2px 6px; }
        .celledit label { font-size: 11px; color: var(--muted); display: flex; align-items: center; gap: 3px; }
        tr.newrow { background: rgba(78,201,176,.08) !important; }
        tr.newrow input[type=text], tr.newrow select { width: 160px; padding: 2px 6px; }
        tr.newrow .colname { display: block; font-size: 10px; color: var(--muted); }

        /* ---- Dải hoàn tác ---- */
        .undobar {
            position: fixed;
            left: 50%;
            bottom: 18px;
            transform: translateX(-50%);
            display: none;
            align-items: center;
            gap: 10px;
            background: var(--panel-2);
            border: 1px solid var(--border);
            border-left: 3px solid var(--ok);
            border-radius: 4px;
            padding: 8px 14px;
            box-shadow: 0 4px 18px rgba(0,0,0,.5);
            z-index: 50;
            font-size: 12px;
        }
        .undobar.show { display: flex; }
        .undobar.bad { border-left-color: var(--err); }

        /* ---- Structure / DDL ---- */
        .section { padding: 12px 14px; }
        .section h3 { font-size: 12px; text-transform: uppercase; letter-spacing: .5px; color: var(--muted); margin: 0 0 8px; }
        pre.ddl {
            margin: 0;
            padding: 12px 14px;
            font-family: Consolas, monospace;
            font-size: 12px;
            line-height: 1.5;
            white-space: pre;
            color: var(--text);
        }
        .flag { color: var(--tok-keyword, #569cd6); }
        .yes { color: var(--ok); }
        .no  { color: var(--muted); }

        /* ---- SQL ---- */
        #sqlBox { width: 100%; height: 140px; resize: vertical; white-space: pre; tab-size: 4; }
        .sqlhead { padding: 10px 12px; border-bottom: 1px solid var(--border); background: var(--panel-2); flex: 0 0 auto; }
        .hint { color: var(--muted); font-size: 11px; }

        /* ---- Xoá dữ liệu ---- */
        .danger-box {
            border: 1px solid var(--border);
            border-left: 3px solid var(--err);
            border-radius: 4px;
            padding: 14px;
            margin: 0 0 16px;
            background: var(--panel);
        }
        .danger-box h3 { margin: 0 0 4px; font-size: 13px; color: var(--err); text-transform: none; letter-spacing: 0; }
        .danger-box p.hint { margin: 0 0 12px; }
        .chk { display: flex; align-items: center; gap: 8px; padding: 3px 0; font-family: Consolas, monospace; font-size: 12px; }
        .chk .tmeta { color: var(--muted); font-size: 11px; }
        .confirm-row { display: flex; align-items: center; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
        .confirm-row input[type=text] { min-width: 240px; font-family: Consolas, monospace; }
        .filter-row { display: flex; gap: 6px; margin-bottom: 6px; align-items: center; flex-wrap: wrap; }
        .filter-row select, .filter-row input { font-family: Consolas, monospace; }
        .msg { margin-top: 10px; font-size: 12px; }
        .msg.ok { color: var(--ok); }
        .msg.err { color: var(--err); }
    </style>
</head>
<body>
    <header>
        <h1>🗄️ Db</h1>
        <span class="conninfo" id="connInfo">…</span>
        <a class="navlink" id="fileLink" href="#">🗂️ Files</a>
        <span class="warn">⚠ Dev tool — xem/sửa/xoá dữ liệu, không auth</span>
    </header>

    <div class="layout">
        <aside>
            <div class="tree-title">Bảng</div>
            <input type="text" class="tbl-filter" id="tblFilter" placeholder="lọc tên bảng…">
            <ul class="tables" id="tableList"><li class="loading">đang tải…</li></ul>
        </aside>

        <main>
            <div class="tabs">
                <div class="tab active" data-pane="data">Data</div>
                <div class="tab" data-pane="structure">Structure</div>
                <div class="tab" data-pane="ddl">DDL</div>
                <div class="tab" data-pane="sql">SQL</div>
                <div class="tab" data-pane="dump">⬇ Dump</div>
                <div class="tab danger" data-pane="clear">🗑 Xoá dữ liệu</div>
            </div>

            <!-- ---------- Data ---------- -->
            <div class="pane active" id="pane-data">
                <div class="toolbar">
                    <input type="text" id="searchBox" placeholder="tìm trên mọi cột…" style="width:200px">
                    <button id="searchBtn">Tìm</button>
                    <button class="ghost" id="reloadBtn">↻</button>
                    <button class="ghost" id="newRowBtn">➕ Dòng mới</button>
                    <button id="saveBtn" disabled>💾 Lưu thay đổi</button>
                    <label class="hint" title="Mở khoá các cột hệ thống tự tính (devtools.db.derived_columns)">
                        <input type="checkbox" id="forceDerived"> ⚠ sửa liều
                    </label>
                    <span class="spacer"></span>
                    <label class="hint">mỗi trang
                        <select id="perPage">
                            <option>25</option><option selected>50</option>
                            <option>100</option><option>200</option><option>500</option>
                        </select>
                    </label>
                    <button class="ghost" id="prevBtn">‹</button>
                    <span class="pageinfo" id="pageInfo">—</span>
                    <button class="ghost" id="nextBtn">›</button>
                    <button class="ghost" id="csvBtn">⬇ CSV</button>
                </div>
                <div class="gridwrap" id="dataGrid"><div class="empty">Chọn một bảng bên trái.</div></div>
            </div>

            <!-- ---------- Structure ---------- -->
            <div class="pane" id="pane-structure">
                <div class="gridwrap" id="structBox"><div class="empty">Chọn một bảng bên trái.</div></div>
            </div>

            <!-- ---------- DDL ---------- -->
            <div class="pane" id="pane-ddl">
                <div class="gridwrap"><pre class="ddl" id="ddlBox">Chọn một bảng bên trái.</pre></div>
            </div>

            <!-- ---------- SQL ---------- -->
            <div class="pane" id="pane-sql">
                <div class="sqlhead">
                    <textarea id="sqlBox" spellcheck="false" placeholder="SELECT * FROM migrations LIMIT 10"></textarea>
                    <div class="toolbar" style="padding:8px 0 0; background:transparent; border:0">
                        <button id="runSqlBtn">▶ Chạy (Ctrl+Enter)</button>
                        <span class="hint">Chỉ đọc — SELECT / SHOW / DESCRIBE / EXPLAIN. Thiếu LIMIT sẽ tự thêm LIMIT 200.</span>
                        <span class="spacer"></span>
                        <span class="msg" id="sqlMsg"></span>
                    </div>
                </div>
                <div class="gridwrap" id="sqlGrid"><div class="empty">Chưa chạy câu nào.</div></div>
            </div>

            <!-- ---------- Dump ---------- -->
            <div class="pane" id="pane-dump">
                <div class="gridwrap">
                    <div class="section">
                        <h3>Xuất SQL dump</h3>
                        <p class="hint">
                            Xuất <code>CREATE TABLE</code> (kèm <code>INSERT</code> nếu chọn "Cấu trúc + Dữ liệu")
                            cho các bảng đã chọn, gộp vào 1 file <code>.sql</code>. Chỉ đọc — không đụng dữ liệu.
                        </p>
                        <div id="dumpList"><span class="loading">đang tải…</span></div>
                        <div class="confirm-row">
                            <button class="ghost" id="dumpCheckAllBtn">Chọn tất cả</button>
                            <button class="ghost" id="dumpUncheckAllBtn">Bỏ chọn</button>
                        </div>
                        <div class="confirm-row">
                            <label class="hint"><input type="radio" name="dumpMode" value="full" checked> Cấu trúc + Dữ liệu</label>
                            <label class="hint"><input type="radio" name="dumpMode" value="structure"> Chỉ cấu trúc</label>
                            <button id="dumpBtn">⬇ Tải file .sql</button>
                        </div>
                        <div class="msg" id="dumpMsg"></div>
                    </div>
                </div>
            </div>

            <!-- ---------- Xoá dữ liệu ---------- -->
            <div class="pane" id="pane-clear">
                <div class="gridwrap">
                    <div class="section">

                        <div class="danger-box">
                            <h3>1. Xoá sạch cả bảng (TRUNCATE)</h3>
                            <p class="hint">
                                Xoá toàn bộ dòng và reset AUTO_INCREMENT. Không hoàn tác được
                                (khác với xoá TỪNG DÒNG ở tab Data — cái đó có snapshot).
                                Khoá ngoại được tắt tạm trong lúc chạy nên chọn bảng nào cũng xoá được.
                            </p>
                            <div id="truncList"><span class="loading">đang tải…</span></div>
                            <div class="confirm-row">
                                <button class="ghost" id="checkAllBtn">Chọn tất cả</button>
                                <button class="ghost" id="uncheckAllBtn">Bỏ chọn</button>
                                <span class="hint" id="truncHint">Chọn bảng để biết cần gõ gì.</span>
                            </div>
                            <div class="confirm-row">
                                <input type="text" id="truncConfirm" placeholder="gõ chuỗi xác nhận…">
                                <button class="danger" id="truncBtn">🗑 Xoá sạch bảng đã chọn</button>
                            </div>
                            <div class="msg" id="truncMsg"></div>
                        </div>

                        <div class="danger-box">
                            <h3>2. Xoá theo điều kiện (DELETE … WHERE)</h3>
                            <p class="hint">
                                Chỉ xoá những dòng khớp điều kiện. Bắt buộc có ít nhất 1 điều kiện —
                                muốn xoá sạch thì dùng mục 1.
                            </p>
                            <div class="filter-row">
                                <label class="hint">Bảng</label>
                                <select id="delTable"></select>
                                <button class="ghost" id="addFilterBtn">+ Thêm điều kiện</button>
                                <button class="ghost" id="previewBtn">👁 Xem trước số dòng</button>
                            </div>
                            <div id="filterList"></div>
                            <div class="confirm-row">
                                <input type="text" id="delConfirm" placeholder="gõ tên bảng để xác nhận…">
                                <button class="danger" id="delBtn">🗑 Xoá các dòng khớp</button>
                            </div>
                            <div class="msg" id="delMsg"></div>
                        </div>

                    </div>
                </div>
            </div>
        </main>
    </div>

    <div class="undobar" id="undoBar">
        <span id="undoMsg"></span>
        <button class="ghost mini" id="undoBtn">↩ Hoàn tác</button>
        <button class="ghost mini" id="undoCloseBtn">✕</button>
    </div>

@verbatim
    <script>
    (function () {
        // Base URL = đường dẫn hiện tại (đã bỏ query) → mọi request C&M đi cùng dispatcher.
        const BASE = window.location.pathname;
        function url(method, params) {
            const q = new URLSearchParams(Object.assign({ c: 'Db', m: method }, params || {}));
            return BASE + '?' + q.toString();
        }
        function get(method, params) {
            return fetch(url(method, params)).then(r => r.json());
        }
        function post(method, body) {
            return fetch(url(method), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                body: JSON.stringify(body || {})
            }).then(r => r.json());
        }
        function esc(s) {
            return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        }
        function el(id) { return document.getElementById(id); }

        // Toán tử — khớp DbController::OPERATORS.
        const OPS = [
            ['eq', '='], ['ne', '≠'], ['gt', '>'], ['gte', '≥'], ['lt', '<'], ['lte', '≤'],
            ['like', 'LIKE'], ['not_like', 'NOT LIKE'], ['in', 'IN (a,b,c)'], ['not_in', 'NOT IN'],
            ['between', 'BETWEEN (a,b)'], ['is_null', 'IS NULL'], ['is_not_null', 'IS NOT NULL']
        ];
        const NO_VALUE_OPS = ['is_null', 'is_not_null'];

        let tables   = [];      // [{name, est_rows, size, ...}]
        let sysTables = [];     // bảng hạ tầng — tool từ chối ghi
        let current  = null;    // tên bảng đang xem
        let columns  = [];      // metadata cột của bảng đang xem
        let page = 1, perPage = 50, pages = 1;
        let sortBy = null, sortDir = 'asc', search = '';

        // ---- trạng thái sửa dữ liệu ----
        let rows = [];          // dữ liệu thô của trang đang xem (nguồn cho `original`)
        let rowFlags = [];      // [{truncated:[], binary:[]}] song song theo chỉ số
        let pkCols = [];        // cột khoá chính
        let derivedCols = [];   // cột hệ thống tự tính
        let writable = false;   // bảng có sửa theo dòng được không
        const edits = new Map();  // rowIdx -> { col: value } — thay đổi CHƯA lưu
        let newRow = null;        // object giá trị của dòng đang thêm, null = đang đóng

        window.addEventListener('beforeunload', function (e) {
            if (edits.size || newRow) { e.preventDefault(); e.returnValue = ''; }
        });

        // ============================ Sidebar ============================
        async function loadTables() {
            const d = await get('tables');
            const list = el('tableList');
            if (!d.success) { list.innerHTML = '<li class="loading">Lỗi tải danh sách bảng</li>'; return; }

            tables = d.tables;
            sysTables = d.system_tables || [];
            const c = d.connection;
            el('connInfo').innerHTML =
                '<b>' + esc(c.database) + '</b> @ ' + esc(c.host || '') + ':' + esc(c.port || '') +
                ' · ' + esc(c.driver || '') + ' ' + esc(c.version || '');

            renderTableList();
            renderTruncList();
            renderDumpList();
            renderDelTableOptions();
        }

        function renderTableList() {
            const kw   = el('tblFilter').value.trim().toLowerCase();
            const list = el('tableList');
            const shown = tables.filter(t => !kw || t.name.toLowerCase().includes(kw));

            if (!shown.length) { list.innerHTML = '<li class="loading">(không có bảng nào)</li>'; return; }

            list.innerHTML = '';
            for (const t of shown) {
                const li = document.createElement('li');
                if (t.name === current) li.className = 'active';
                li.innerHTML = '<span class="tname">▤ ' + esc(t.name) + '</span>' +
                               '<span class="tmeta">~' + t.est_rows + ' · ' + esc(t.size) + '</span>';
                li.title = t.name + (t.comment ? ' — ' + t.comment : '');
                li.addEventListener('click', () => selectTable(t.name));
                list.appendChild(li);
            }
        }

        async function selectTable(name) {
            if (!confirmDiscard()) return;
            current = name;
            page = 1; sortBy = null; sortDir = 'asc'; search = '';
            el('searchBox').value = '';
            renderTableList();
            await Promise.all([loadData(), loadStructure(), loadDdl()]);
        }

        function confirmDiscard() {
            if (!edits.size && !newRow) return true;
            if (!confirm('Còn thay đổi chưa lưu. Bỏ hết và tiếp tục?')) return false;
            edits.clear(); newRow = null; refreshSaveBtn();
            return true;
        }

        // ============================= Tabs ==============================
        document.querySelectorAll('.tab').forEach(tab => {
            tab.addEventListener('click', () => {
                document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
                document.querySelectorAll('.pane').forEach(p => p.classList.remove('active'));
                tab.classList.add('active');
                el('pane-' + tab.dataset.pane).classList.add('active');
            });
        });

        // ============================= Data ==============================
        async function loadData() {
            if (!current) return;
            const grid = el('dataGrid');
            grid.innerHTML = '<div class="empty">đang tải…</div>';

            const params = { table: current, page: page, per_page: perPage };
            if (search)  params.search   = search;
            if (sortBy)  { params.sort_by = sortBy; params.sort_dir = sortDir; }

            const d = await get('data', params);
            if (!d.success) { grid.innerHTML = '<div class="empty">' + esc(d.message || 'Lỗi') + '</div>'; return; }

            columns     = d.columns;
            rows        = d.rows;
            rowFlags    = d.row_flags || [];
            pkCols      = d.pk || [];
            derivedCols = d.derived || [];
            writable    = !!d.writable;
            page = d.page; pages = d.pages;

            edits.clear();
            refreshSaveBtn();

            el('pageInfo').textContent = 'trang ' + d.page + '/' + d.pages + ' · ' + d.total + ' dòng';
            el('prevBtn').disabled = d.page <= 1;
            el('nextBtn').disabled = d.page >= d.pages;
            el('newRowBtn').disabled = !writable;

            renderDataGrid();
        }

        function colMeta(name) { return columns.find(c => c.name === name); }

        /**
         * Lý do một ô KHÔNG sửa tại chỗ được, hoặc null nếu sửa được.
         * Ô bị cắt bớt là quan trọng nhất: sửa bản đã cắt rồi lưu = mất đuôi.
         */
        function lockReason(i, name) {
            if (!writable) return 'Bảng không có khoá chính — không sửa theo dòng được.';
            const f = rowFlags[i] || { truncated: [], binary: [] };
            if ((f.binary || []).includes(name)) return 'Giá trị nhị phân — không sửa được ở tool này.';
            if ((f.truncated || []).includes(name)) return 'TRUNCATED';
            if (pkCols.includes(name)) return 'Khoá chính — xoá dòng rồi thêm lại nếu cần đổi.';
            const m = colMeta(name);
            if (m && m.generated) return 'Cột sinh tự động.';
            if (derivedCols.includes(name) && !el('forceDerived').checked) {
                return 'Cột hệ thống tự tính — bật "⚠ sửa liều" nếu thật sự cần.';
            }
            return null;
        }

        function valueHtml(v) {
            if (v === null || v === undefined) return '<span class="null">NULL</span>';
            return esc(v);
        }

        function renderDataGrid() {
            const grid = el('dataGrid');
            if (!columns.length) { grid.innerHTML = '<div class="empty">(bảng không có cột nào)</div>'; return; }

            let h = '<table class="grid"><thead><tr>';
            if (writable) h += '<th class="actcol"></th>';
            for (const c of columns) {
                const arrow = sortBy === c.name ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '';
                const warn  = derivedCols.includes(c.name) ? ' ⚠' : (pkCols.includes(c.name) ? ' 🔑' : '');
                h += '<th data-col="' + esc(c.name) + '"' +
                     (derivedCols.includes(c.name) ? ' class="derived" title="Cột hệ thống tự tính"' : '') + '>' +
                     esc(c.name) + warn + arrow +
                     '<br><span class="ctype">' + esc(c.type) + (c.nullable ? '' : ' · NOT NULL') + '</span>' +
                     '</th>';
            }
            h += '</tr></thead><tbody>';

            if (newRow) h += newRowHtml();

            if (!rows.length && !newRow) {
                h += '</tbody></table><div class="empty">(không có dòng nào)</div>';
                grid.innerHTML = h;
                bindGrid();
                return;
            }

            rows.forEach((r, i) => {
                h += '<tr data-row="' + i + '">';
                if (writable) {
                    h += '<td class="actcol">' +
                         '<button class="mini danger" data-act="del" data-row="' + i + '" title="Xoá dòng">✕</button> ' +
                         '<button class="mini ghost" data-act="clone" data-row="' + i + '" title="Nhân bản">⧉</button>' +
                         '</td>';
                }
                for (const c of columns) {
                    const lock  = lockReason(i, c.name);
                    const edited = edits.has(i) && (c.name in edits.get(i));
                    const shown = edited ? edits.get(i)[c.name] : r[c.name];

                    const cls = ['cell'];
                    if (edited) cls.push('edited');
                    if (lock) cls.push('locked'); else cls.push('editable');

                    let inner = valueHtml(shown);
                    if (lock === 'TRUNCATED') {
                        inner += ' <button class="lockbtn" data-act="unlock" data-row="' + i +
                                 '" data-col="' + esc(c.name) + '" title="Ô bị cắt bớt — tải bản đầy đủ để sửa">🔒</button>';
                    }

                    h += '<td class="' + cls.join(' ') + '" data-row="' + i + '" data-col="' + esc(c.name) + '"' +
                         ' title="' + esc(lock && lock !== 'TRUNCATED' ? lock : (shown === null ? 'NULL' : shown)) + '">' +
                         inner + '</td>';
                }
                h += '</tr>';
            });

            grid.innerHTML = h + '</tbody></table>';
            bindGrid();
        }

        function bindGrid() {
            document.querySelectorAll('#dataGrid th[data-col]').forEach(th => {
                th.addEventListener('click', () => {
                    const col = th.dataset.col;
                    if (sortBy === col) sortDir = sortDir === 'asc' ? 'desc' : 'asc';
                    else { sortBy = col; sortDir = 'asc'; }
                    page = 1;
                    if (confirmDiscard()) loadData();
                });
            });

            document.querySelectorAll('#dataGrid td.editable').forEach(td => {
                td.addEventListener('dblclick', () => editCell(td));
            });

            document.querySelectorAll('#dataGrid [data-act]').forEach(b => {
                b.addEventListener('click', ev => {
                    ev.stopPropagation();
                    const i = +b.dataset.row;
                    if (b.dataset.act === 'del')    return deleteRow(i);
                    if (b.dataset.act === 'clone')  return openNewRow(rows[i]);
                    if (b.dataset.act === 'unlock') return unlockCell(i, b.dataset.col);
                });
            });

            const nr = document.querySelector('#dataGrid tr.newrow');
            if (nr) {
                nr.querySelector('[data-act="save-new"]').addEventListener('click', saveNewRow);
                nr.querySelector('[data-act="cancel-new"]').addEventListener('click', () => {
                    newRow = null; renderDataGrid();
                });
            }
        }

        // ---- sửa 1 ô ----
        function editCell(td) {
            const i = +td.dataset.row, name = td.dataset.col;
            const m = colMeta(name);
            const cur = (edits.has(i) && name in edits.get(i)) ? edits.get(i)[name] : rows[i][name];

            const box = document.createElement('div');
            box.className = 'celledit';

            let input;
            if (m && m.enum) {
                input = document.createElement('select');
                (m.enum).forEach(v => {
                    const o = document.createElement('option');
                    o.value = v; o.textContent = v; input.appendChild(o);
                });
                input.value = cur === null ? m.enum[0] : cur;
            } else {
                input = document.createElement('input');
                input.type = 'text';
                input.value = cur === null ? '' : cur;
            }
            box.appendChild(input);

            let nullBox = null;
            if (m && m.nullable) {
                const lab = document.createElement('label');
                nullBox = document.createElement('input');
                nullBox.type = 'checkbox';
                nullBox.checked = cur === null;
                lab.appendChild(nullBox);
                lab.appendChild(document.createTextNode('NULL'));
                lab.title = 'Tick = ghi NULL thật. Bỏ tick + để trống = chuỗi rỗng. Hai thứ khác nhau.';
                box.appendChild(lab);
                nullBox.addEventListener('change', () => { input.disabled = nullBox.checked; });
                input.disabled = nullBox.checked;
            }

            td.innerHTML = '';
            td.appendChild(box);
            input.focus();
            if (input.select) input.select();

            const commit = () => {
                const val = (nullBox && nullBox.checked) ? null : input.value;
                const old = rows[i][name];
                if (!edits.has(i)) edits.set(i, {});
                if (val === old || (val === '' && old === null && !(nullBox && nullBox.checked))) {
                    delete edits.get(i)[name];
                    if (!Object.keys(edits.get(i)).length) edits.delete(i);
                } else {
                    edits.get(i)[name] = val;
                }
                refreshSaveBtn();
                renderDataGrid();
            };
            const cancel = () => renderDataGrid();

            input.addEventListener('keydown', e => {
                if (e.key === 'Enter') { e.preventDefault(); commit(); }
                if (e.key === 'Escape') { e.preventDefault(); cancel(); }
            });
            input.addEventListener('blur', () => setTimeout(() => {
                if (document.body.contains(input)) commit();
            }, 120));
        }

        /** Ô bị cắt bớt: tải bản đầy đủ rồi mới cho sửa. */
        async function unlockCell(i, name) {
            const key = keyOf(rows[i]);
            const d = await get('rowByKey', { table: current, key: JSON.stringify(key) });
            if (!d.success) { flash(d.message || 'Không tải được dòng', false); return; }

            rows[i] = d.row;
            (rowFlags[i] = rowFlags[i] || {}).truncated =
                (rowFlags[i].truncated || []).filter(c => c !== name);
            renderDataGrid();
        }

        function keyOf(row) {
            const k = {};
            pkCols.forEach(c => { k[c] = row[c]; });
            return k;
        }

        function refreshSaveBtn() {
            const n = edits.size;
            const b = el('saveBtn');
            b.disabled = n === 0;
            b.textContent = n ? ('💾 Lưu ' + n + ' dòng') : '💾 Lưu thay đổi';
        }

        async function saveEdits() {
            const force = el('forceDerived').checked ? 1 : 0;
            let ok = 0;
            const failed = [];

            for (const [i, vals] of Array.from(edits.entries())) {
                const original = {};
                Object.keys(vals).forEach(c => { original[c] = rows[i][c]; });

                const d = await post('updateRow', {
                    table: current, key: keyOf(rows[i]),
                    original: original, values: vals, force_derived: force
                });

                if (d.success) {
                    rows[i] = d.row;
                    edits.delete(i);
                    ok++;
                    lastWrite = d;
                } else {
                    failed.push('• dòng ' + (i + 1) + ': ' + (d.message || 'lỗi'));
                    if (d.current) rows[i] = d.current;   // 409 → cho thấy giá trị mới nhất
                }
            }

            refreshSaveBtn();
            renderDataGrid();

            if (failed.length) {
                flash('Lưu được ' + ok + ' dòng, lỗi ' + failed.length + ':\n' + failed.join('\n'), false);
            } else {
                showUndo('✔ Đã sửa ' + ok + ' dòng', lastWrite);
            }
        }

        // ---- thêm dòng ----
        function openNewRow(from) {
            newRow = {};
            for (const c of columns) {
                if (c.auto || c.generated) continue;
                if (from && !pkCols.includes(c.name)) {
                    newRow[c.name] = from[c.name] === null ? '' : String(from[c.name]);
                } else {
                    newRow[c.name] = '';
                }
            }
            renderDataGrid();
            const first = document.querySelector('#dataGrid tr.newrow input, #dataGrid tr.newrow select');
            if (first) first.focus();
        }

        function newRowHtml() {
            let h = '<tr class="newrow">';
            h += '<td class="actcol">' +
                 '<button class="mini" data-act="save-new">Lưu</button> ' +
                 '<button class="mini ghost" data-act="cancel-new">✕</button></td>';

            for (const c of columns) {
                if (!(c.name in newRow)) {
                    h += '<td class="locked"><span class="null">tự sinh</span></td>';
                    continue;
                }
                const ph = c.default !== null ? 'default: ' + c.default : (c.nullable ? 'NULL' : 'bắt buộc');
                let field;
                if (c.enum) {
                    field = '<select data-new="' + esc(c.name) + '"><option value="">— để trống —</option>' +
                            c.enum.map(v => '<option' + (newRow[c.name] === v ? ' selected' : '') +
                                            '>' + esc(v) + '</option>').join('') + '</select>';
                } else {
                    field = '<input type="text" data-new="' + esc(c.name) + '" value="' +
                            esc(newRow[c.name]) + '" placeholder="' + esc(ph) + '">';
                }
                h += '<td>' + field + '</td>';
            }
            return h + '</tr>';
        }

        async function saveNewRow() {
            const values = {};
            document.querySelectorAll('#dataGrid tr.newrow [data-new]').forEach(inp => {
                const name = inp.dataset.new;
                newRow[name] = inp.value;
                // Ô để trống = "không gửi cột này" → DB dùng DEFAULT. Muốn NULL
                // tường minh thì gõ chữ NULL.
                if (inp.value === '') return;
                values[name] = inp.value.toUpperCase() === 'NULL' ? null : inp.value;
            });

            const d = await post('insertRow', {
                table: current, values: values,
                force_derived: el('forceDerived').checked ? 1 : 0
            });

            if (!d.success) { flash(d.message || 'Lỗi', false); return; }

            newRow = null;
            await loadData();
            showUndo('✔ Đã thêm 1 dòng', d);
        }

        // ---- xoá 1 dòng ----
        async function deleteRow(i) {
            const label = pkCols.map(c => c + '=' + rows[i][c]).join(', ');
            if (!confirm('Xoá dòng ' + label + ' ?\n\nCó thể hoàn tác ngay sau đó.')) return;

            const d = await post('deleteRow', {
                table: current, key: keyOf(rows[i]), original: rows[i]
            });
            if (!d.success) { flash(d.message || 'Lỗi', false); return; }

            await loadData();
            showUndo('✔ Đã xoá 1 dòng', d);
        }

        // ---- dải hoàn tác ----
        let lastWrite = null;
        let undoTimer = null;

        function showUndo(msg, d) {
            lastWrite = d || null;
            el('undoMsg').textContent = msg;
            el('undoBar').classList.remove('bad');
            el('undoBar').classList.add('show');
            el('undoBtn').style.display = (d && d.undo_id) ? '' : 'none';

            clearTimeout(undoTimer);
            undoTimer = setTimeout(hideUndo, 12000);
        }

        function flash(msg, ok) {
            lastWrite = null;
            el('undoMsg').textContent = msg;
            el('undoBar').classList.toggle('bad', !ok);
            el('undoBar').classList.add('show');
            el('undoBtn').style.display = 'none';
            clearTimeout(undoTimer);
            undoTimer = setTimeout(hideUndo, 15000);
        }

        function hideUndo() { el('undoBar').classList.remove('show'); }

        el('undoCloseBtn').addEventListener('click', hideUndo);

        el('undoBtn').addEventListener('click', async () => {
            if (!lastWrite || !lastWrite.undo_id) return;
            const d = await post('undo', { undo_id: lastWrite.undo_id });
            if (!d.success) { flash(d.message || 'Không hoàn tác được', false); return; }
            await loadData();
            flash('↩ ' + d.message, true);
        });

        // ---- toolbar Data ----
        el('saveBtn').addEventListener('click', saveEdits);
        el('newRowBtn').addEventListener('click', () => openNewRow(null));
        el('forceDerived').addEventListener('change', renderDataGrid);
        el('searchBtn').addEventListener('click', () => {
            if (!confirmDiscard()) return;
            search = el('searchBox').value.trim(); page = 1; loadData();
        });
        el('searchBox').addEventListener('keydown', e => { if (e.key === 'Enter') el('searchBtn').click(); });
        el('reloadBtn').addEventListener('click', () => { if (confirmDiscard()) loadData(); });
        el('perPage').addEventListener('change', () => {
            if (!confirmDiscard()) return;
            perPage = +el('perPage').value; page = 1; loadData();
        });
        el('prevBtn').addEventListener('click', () => { if (page > 1 && confirmDiscard()) { page--; loadData(); } });
        el('nextBtn').addEventListener('click', () => { if (page < pages && confirmDiscard()) { page++; loadData(); } });
        el('csvBtn').addEventListener('click', () => {
            if (!current) return;
            const p = { table: current };
            if (search) p.search = search;
            if (sortBy) { p.sort_by = sortBy; p.sort_dir = sortDir; }
            const a = document.createElement('a');
            a.href = url('exportCsv', p);
            document.body.appendChild(a); a.click(); a.remove();
        });

        // =========================== Structure ===========================
        async function loadStructure() {
            if (!current) return;
            const d = await get('structure', { table: current });
            const box = el('structBox');
            if (!d.success) { box.innerHTML = '<div class="empty">' + esc(d.message || 'Lỗi') + '</div>'; return; }

            let h = '<div class="section"><h3>Cột (' + d.columns.length + ')</h3>';
            h += '<table class="grid"><thead><tr><th>#</th><th>Tên</th><th>Kiểu</th><th>Null</th><th>Key</th><th>Default</th><th>Extra</th><th>Ghi chú</th></tr></thead><tbody>';
            d.columns.forEach((c, i) => {
                h += '<tr>' +
                     '<td>' + (i + 1) + '</td>' +
                     '<td>' + esc(c.name) + (c.derived ? ' ⚠' : '') + '</td>' +
                     '<td>' + esc(c.type) + '</td>' +
                     '<td class="' + (c.nullable ? 'yes' : 'no') + '">' + (c.nullable ? 'YES' : 'NO') + '</td>' +
                     '<td>' + esc(c.key || '') + '</td>' +
                     '<td>' + (c.default === null ? '<span class="null">NULL</span>' : esc(c.default)) + '</td>' +
                     '<td>' + esc(c.extra || '') + '</td>' +
                     '<td>' + esc(c.comment || '') + '</td>' +
                     '</tr>';
            });
            h += '</tbody></table>';
            if ((d.derived || []).length) {
                h += '<p class="hint">⚠ Cột hệ thống tự tính: ' +
                     esc(d.derived.join(', ')) + ' — sửa tay sẽ bị lần tính lại kế tiếp đè mất.</p>';
            }
            h += '</div>';

            h += '<div class="section"><h3>Index (' + d.indexes.length + ')</h3>';
            if (!d.indexes.length) {
                h += '<div class="hint">(không có index)</div>';
            } else {
                h += '<table class="grid"><thead><tr><th>Tên</th><th>Unique</th><th>Kiểu</th><th>Cột</th></tr></thead><tbody>';
                for (const ix of d.indexes) {
                    h += '<tr><td>' + esc(ix.name) + '</td>' +
                         '<td class="' + (ix.unique ? 'yes' : 'no') + '">' + (ix.unique ? 'YES' : 'no') + '</td>' +
                         '<td>' + esc(ix.type) + '</td>' +
                         '<td>' + esc(ix.columns.join(', ')) + '</td></tr>';
                }
                h += '</tbody></table>';
            }
            box.innerHTML = h + '</div>';
        }

        // ============================== DDL ==============================
        async function loadDdl() {
            if (!current) return;
            const d = await get('ddl', { table: current });
            el('ddlBox').textContent = d.success ? d.ddl : (d.message || 'Lỗi');
        }

        // ============================== SQL ==============================
        function renderReadOnlyGrid(cols, data) {
            if (!data.length) return '<div class="empty">(không có dòng nào)</div>';

            let h = '<table class="grid"><thead><tr>';
            for (const c of cols) h += '<th>' + esc(c) + '</th>';
            h += '</tr></thead><tbody>';
            for (const r of data) {
                h += '<tr>';
                for (const c of cols) {
                    const v = r[c];
                    h += '<td title="' + esc(v === null || v === undefined ? 'NULL' : v) + '">' +
                         valueHtml(v) + '</td>';
                }
                h += '</tr>';
            }
            return h + '</tbody></table>';
        }

        async function runSql() {
            const sql = el('sqlBox').value.trim();
            if (!sql) return;

            const msg = el('sqlMsg');
            msg.className = 'msg';
            msg.textContent = 'đang chạy…';
            el('runSqlBtn').disabled = true;

            try {
                const d = await post('query', { sql: sql });
                if (!d.success) {
                    msg.className = 'msg err';
                    msg.textContent = '✖ ' + (d.message || 'Lỗi');
                    el('sqlGrid').innerHTML = '<div class="empty">—</div>';
                    return;
                }
                msg.className = 'msg ok';
                msg.textContent = '✔ ' + d.count + ' dòng · ' + d.ms + ' ms' +
                                  (d.limit_added ? ' · đã tự thêm LIMIT' : '');
                el('sqlGrid').innerHTML = renderReadOnlyGrid(d.columns, d.rows);
            } catch (e) {
                msg.className = 'msg err';
                msg.textContent = '✖ Lỗi mạng';
            } finally {
                el('runSqlBtn').disabled = false;
            }
        }
        el('runSqlBtn').addEventListener('click', runSql);
        el('sqlBox').addEventListener('keydown', e => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); runSql(); }
            if (e.key === 'Tab') {
                e.preventDefault();
                const t = e.target;
                t.setRangeText('\t', t.selectionStart, t.selectionEnd, 'end');
            }
        });

        // ===================== Xoá 1: TRUNCATE bảng ======================
        function renderTruncList() {
            const box = el('truncList');
            box.innerHTML = '';
            for (const t of tables) {
                const sys = sysTables.includes(t.name);
                const row = document.createElement('label');
                row.className = 'chk';
                row.innerHTML = '<input type="checkbox" value="' + esc(t.name) + '"' + (sys ? ' disabled' : '') + '>' +
                                '<span>' + esc(t.name) + (sys ? ' 🔒' : '') + '</span>' +
                                '<span class="tmeta">' + (sys ? 'bảng hạ tầng — không cho xoá'
                                    : '~' + t.est_rows + ' dòng · ' + esc(t.size)) + '</span>';
                if (!sys) row.querySelector('input').addEventListener('change', updateTruncHint);
                box.appendChild(row);
            }
            updateTruncHint();
        }

        function checkedTables() {
            return Array.from(el('truncList').querySelectorAll('input:checked')).map(i => i.value);
        }

        // ---- Dump SQL — cùng danh sách bảng, không khoá bảng hạ tầng vì chỉ đọc ----
        function renderDumpList() {
            const box = el('dumpList');
            box.innerHTML = '';
            for (const t of tables) {
                const sys = sysTables.includes(t.name);
                const row = document.createElement('label');
                row.className = 'chk';
                row.innerHTML = '<input type="checkbox" value="' + esc(t.name) + '" checked>' +
                                '<span>' + esc(t.name) + (sys ? ' 🔒' : '') + '</span>' +
                                '<span class="tmeta">~' + t.est_rows + ' dòng · ' + esc(t.size) + '</span>';
                box.appendChild(row);
            }
        }

        function checkedDumpTables() {
            return Array.from(el('dumpList').querySelectorAll('input:checked')).map(i => i.value);
        }

        el('dumpCheckAllBtn').addEventListener('click', () => {
            el('dumpList').querySelectorAll('input').forEach(i => i.checked = true);
        });
        el('dumpUncheckAllBtn').addEventListener('click', () => {
            el('dumpList').querySelectorAll('input').forEach(i => i.checked = false);
        });
        el('dumpBtn').addEventListener('click', () => {
            const chosen = checkedDumpTables();
            const msg = el('dumpMsg');
            if (!chosen.length) {
                msg.textContent = 'Chọn ít nhất 1 bảng.'; msg.className = 'msg err';
                return;
            }
            msg.textContent = ''; msg.className = 'msg';
            const structureOnly = document.querySelector('input[name=dumpMode]:checked').value === 'structure';
            const a = document.createElement('a');
            a.href = url('dumpSql', { tables: chosen.join(','), structure_only: structureOnly ? 1 : 0 });
            document.body.appendChild(a); a.click(); a.remove();
        });

        // Chuỗi xác nhận phải khớp DbController::truncate():
        // 1 bảng → gõ tên bảng; nhiều bảng → gõ "XOA HET".
        function expectedTruncConfirm() {
            const c = checkedTables();
            if (c.length === 0) return null;
            return c.length === 1 ? c[0] : 'XOA HET';
        }

        function updateTruncHint() {
            const exp = expectedTruncConfirm();
            const hint = el('truncHint');
            if (!exp) { hint.textContent = 'Chọn bảng để biết cần gõ gì.'; hint.className = 'hint'; return; }
            hint.innerHTML = 'Đã chọn <b>' + checkedTables().length + '</b> bảng — gõ <b>' + esc(exp) + '</b> để xác nhận.';
            hint.className = 'hint';
            el('truncConfirm').placeholder = 'gõ: ' + exp;
        }

        el('checkAllBtn').addEventListener('click', () => {
            el('truncList').querySelectorAll('input:not([disabled])').forEach(i => i.checked = true);
            updateTruncHint();
        });
        el('uncheckAllBtn').addEventListener('click', () => {
            el('truncList').querySelectorAll('input').forEach(i => i.checked = false);
            updateTruncHint();
        });

        el('truncBtn').addEventListener('click', async () => {
            const list = checkedTables();
            const msg  = el('truncMsg');
            msg.className = 'msg';

            if (!list.length) { msg.className = 'msg err'; msg.textContent = '✖ Chưa chọn bảng nào.'; return; }

            const exp = expectedTruncConfirm();
            if (el('truncConfirm').value.trim() !== exp) {
                msg.className = 'msg err';
                msg.textContent = '✖ Chuỗi xác nhận chưa đúng — cần gõ chính xác: ' + exp;
                return;
            }
            if (!confirm('Xoá SẠCH ' + list.length + ' bảng:\n\n' + list.join('\n') + '\n\nKhông hoàn tác được. Tiếp tục?')) return;

            el('truncBtn').disabled = true;
            msg.textContent = 'đang xoá…';
            try {
                const d = await post('truncate', { tables: list, confirm: el('truncConfirm').value.trim() });
                msg.className = 'msg ' + (d.success ? 'ok' : 'err');
                msg.textContent = (d.success ? '✔ ' : '✖ ') + (d.message || '');
                if (d.success) {
                    el('truncConfirm').value = '';
                    el('uncheckAllBtn').click();
                    await loadTables();
                    if (current) loadData();
                }
            } catch (e) {
                msg.className = 'msg err';
                msg.textContent = '✖ Lỗi mạng';
            } finally {
                el('truncBtn').disabled = false;
            }
        });

        // ================= Xoá 2: DELETE theo điều kiện ==================
        function renderDelTableOptions() {
            const sel = el('delTable');
            const keep = sel.value;
            sel.innerHTML = tables
                .filter(t => !sysTables.includes(t.name))
                .map(t => '<option value="' + esc(t.name) + '">' + esc(t.name) + '</option>').join('');
            if (keep && tables.some(t => t.name === keep)) sel.value = keep;
            onDelTableChange();
        }

        let delColumns = [];
        async function onDelTableChange() {
            const t = el('delTable').value;
            el('delConfirm').placeholder = 'gõ: ' + t;
            el('filterList').innerHTML = '';
            if (!t) { delColumns = []; return; }
            const d = await get('structure', { table: t });
            delColumns = d.success ? d.columns : [];
            addFilterRow();
        }
        el('delTable').addEventListener('change', onDelTableChange);

        function addFilterRow() {
            if (!delColumns.length) return;
            const row = document.createElement('div');
            row.className = 'filter-row';
            row.innerHTML =
                '<select class="f-col">' +
                    delColumns.map(c => '<option value="' + esc(c.name) + '">' + esc(c.name) + '</option>').join('') +
                '</select>' +
                '<select class="f-op">' +
                    OPS.map(o => '<option value="' + o[0] + '">' + esc(o[1]) + '</option>').join('') +
                '</select>' +
                '<input type="text" class="f-val" placeholder="giá trị" style="width:220px">' +
                '<button class="ghost f-del">✕</button>';

            row.querySelector('.f-op').addEventListener('change', function () {
                row.querySelector('.f-val').style.display = NO_VALUE_OPS.includes(this.value) ? 'none' : '';
            });
            row.querySelector('.f-del').addEventListener('click', () => row.remove());
            el('filterList').appendChild(row);
        }
        el('addFilterBtn').addEventListener('click', addFilterRow);

        function collectFilters() {
            return Array.from(el('filterList').querySelectorAll('.filter-row')).map(r => ({
                column: r.querySelector('.f-col').value,
                op:     r.querySelector('.f-op').value,
                value:  r.querySelector('.f-val').value
            }));
        }

        el('previewBtn').addEventListener('click', async () => {
            const msg = el('delMsg');
            const filters = collectFilters();
            if (!filters.length) { msg.className = 'msg err'; msg.textContent = '✖ Chưa có điều kiện nào.'; return; }

            msg.className = 'msg';
            msg.textContent = 'đang đếm…';
            const d = await post('countRows', { table: el('delTable').value, filters: filters });
            msg.className = 'msg ' + (d.success ? 'ok' : 'err');
            msg.textContent = d.success
                ? '👁 Khớp ' + d.count + ' dòng — bấm "Xoá các dòng khớp" để xoá.'
                : '✖ ' + (d.message || 'Lỗi');
        });

        el('delBtn').addEventListener('click', async () => {
            const table   = el('delTable').value;
            const filters = collectFilters();
            const msg     = el('delMsg');
            msg.className = 'msg';

            if (!filters.length) {
                msg.className = 'msg err';
                msg.textContent = '✖ Phải có ít nhất 1 điều kiện. Muốn xoá sạch thì dùng mục 1.';
                return;
            }
            if (el('delConfirm').value.trim() !== table) {
                msg.className = 'msg err';
                msg.textContent = '✖ Gõ đúng tên bảng "' + table + '" để xác nhận.';
                return;
            }
            if (!confirm('Xoá các dòng khớp điều kiện trong bảng ' + table + '?\n\nKhông hoàn tác được.')) return;

            el('delBtn').disabled = true;
            msg.textContent = 'đang xoá…';
            try {
                const d = await post('deleteRows', {
                    table: table, filters: filters, confirm: el('delConfirm').value.trim()
                });
                msg.className = 'msg ' + (d.success ? 'ok' : 'err');
                msg.textContent = (d.success ? '✔ ' : '✖ ') + (d.message || '');
                if (d.success) {
                    el('delConfirm').value = '';
                    await loadTables();
                    if (current === table) loadData();
                }
            } catch (e) {
                msg.className = 'msg err';
                msg.textContent = '✖ Lỗi mạng';
            } finally {
                el('delBtn').disabled = false;
            }
        });

        // ============================== Init =============================
        el('tblFilter').addEventListener('input', renderTableList);
        el('fileLink').href = BASE + '?' + new URLSearchParams({ c: 'Check', m: 'index' }).toString();
        loadTables();
    })();
    </script>
@endverbatim
</body>
</html>
