// Android-only adapter. The game and its original restore point remain in WebView storage.
(() => {
    'use strict';
    const bridge = window.DeviceBackups;
    const codec = window.EvolveSave;
    if (!bridge || !codec) return;
    const names = {auto:'15 minutes', daily:'Daily', prestige:'Pre-prestige',
        import:'Before import', reset:'Before reset', manual:'Manual', damaged:'Damaged'};
    let dialog, list, notice, folder, nameInput, filter;
    let warned = false;

    function valid(state) {
        return state && state.evolution && state.settings && state.stats &&
            'plasmid' in state.stats && state.race && typeof state.race.species === 'string';
    }
    function capture(kind, label = '', stored) {
        try {
            let data, state;
            if (stored !== undefined) {
                // Preserve the exact checkpoint chosen by the game, even for multi-stage resets.
                state = codec.decodeSaveString(stored);
                data = codec.encodeExportString(state);
            } else {
                data = window.exportGame();
                if (!data.startsWith('EvS')) return false;
                state = codec.decodeExportString(data);
            }
            if (!valid(state)) return false;
            const race = state.race.species.replace(/_/g,' ');
            const year = state.city?.calendar?.year;
            const summary = race.charAt(0).toUpperCase() + race.slice(1) +
                (Number.isFinite(year) ? ' · Year ' + year : '');
            return bridge.snapshot(kind,label,summary.slice(0,160),data);
        } catch (_) { return false; }
    }
    function warnOnce() {
        if (!warned) {
            warned = true;
            alert('A backup could not be saved. Check free space and export a copy from Settings when available.');
        }
    }

    // Same-window storage writes do not emit a storage event. Always do the original
    // write first, and never let an archive error interrupt a prestige in progress.
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key,value) {
        const result = setItem.apply(this,arguments);
        if (key === 'evolveBak' && this === localStorage && !capture('prestige','',value)) {
            setTimeout(warnOnce,0);
        }
        return result;
    };

    function guard(method, kind, label) {
        const original = window[method];
        if (typeof original !== 'function') return;
        window[method] = function(...args) {
            if (kind === 'import') {
                // Reject invalid imports before they can evict a useful restore point.
                try {
                    const state = args[1] ? codec.decodeSaveString(args[0]) : codec.decodeExportString(args[0]);
                    if (!valid(state)) throw new Error();
                } catch (_) {
                    alert('Could not read this save. Your current game is unchanged.');
                    return;
                }
            }
            if (!capture(kind,label) && !confirm('Backup failed. Continue without saving your current game?')) return;
            return original.apply(this,args);
        };
    }

    // Accumulate only foreground play time. Carry unfinished intervals across reloads.
    function schedule() {
        const key = 'android.backups.playMs';
        let elapsed = Math.min(900000,Math.max(0,Number(localStorage.getItem(key)) || 0));
        let last = document.hidden ? null : performance.now();
        const history = JSON.parse(bridge.list() || '[]');
        const daily = history.find(row => row.kind === 'daily');
        let day = daily ? new Date(daily.time).toDateString() : '';
        function tick() {
            const now = performance.now();
            if (last !== null) elapsed += Math.min(60000,Math.max(0,now-last));
            last = document.hidden ? null : now;
            if (!document.hidden && typeof window.exportGame === 'function') {
                const today = new Date().toDateString();
                if (today !== day && capture('daily')) day = today;
                if (elapsed >= 900000) {
                    if (capture('auto')) elapsed = 0;
                    else warnOnce();
                }
            }
            try { localStorage.setItem(key,String(Math.floor(elapsed))); } catch (_) {}
        }
        setInterval(tick,30000);
        document.addEventListener('visibilitychange',tick);
        window.addEventListener('pagehide',tick);
    }

    function node(parent,tag,text,cls) {
        const el = document.createElement(tag);
        if (cls) el.className = cls;
        if (text) el.textContent = text;
        parent.append(el);
        return el;
    }
    function button(parent,text,click,cls) {
        const el = node(parent,'button',text,cls);
        el.type = 'button';
        el.addEventListener('click',click);
        return el;
    }
    function status(text) { notice.textContent = text; }
    function refreshFolder() {
        if (!folder) return;
        const mode = bridge.status();
        folder.replaceChildren();
        node(folder,'strong',mode === 'off' ? 'Folder copies off' :
            mode === 'failed' ? 'Folder copy failed' : mode === 'ok' ? 'Last folder copy succeeded' : 'Folder connected');
        node(folder,'p','Save future daily, manual and pre-event copies as text files. Files in this folder stay until you delete them.');
        const actions = node(folder,'div','','bmActions');
        button(actions,mode === 'off' ? 'Choose folder' : 'Change folder',() => bridge.choose());
        if (mode !== 'off') button(actions,'Disconnect',() => {
            bridge.disconnect();
            refreshFolder();
            status('Folder disconnected. Existing files kept.');
        });
    }
    function load(row) {
        const data = bridge.load(row.id);
        if (data) {
            try { if (valid(codec.decodeExportString(data))) return data; } catch (_) {}
        }
        status('This copy is missing or damaged. Try another backup.');
        return null;
    }
    function restore(row,description) {
        const data = load(row);
        if (!data || !confirm('Replace your current game with ' + description + '?')) return;
        const state = codec.decodeExportString(data);
        if (typeof window.importGame !== 'function' || typeof window.exportGame !== 'function') {
            if (!confirm('The game did not finish loading. Replace its local save without a new backup?')) return;
            localStorage.setItem('evolved',codec.encodeSaveString(state));
            location.reload();
        } else if (row.kind === 'prestige') {
            // Use the same research rollback rules as the built-in Restore Backup.
            window.importGame(codec.encodeSaveString(state),true);
        } else {
            window.importGame(data);
        }
    }
    function render() {
        list.replaceChildren();
        const rows = JSON.parse(bridge.list() || 'null');
        if (!rows) return status('Could not read backup history.');
        for (const row of rows) {
            if (filter.value && filter.value !== row.kind) continue;
            const card = node(list,'article');
            const date = new Date(row.time).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
            const title = row.label || names[row.kind];
            node(card,'strong',title);
            node(card,'small',date + (row.label ? ' · ' + names[row.kind] : ''));
            node(card,'p',row.summary);
            const actions = node(card,'div','','bmActions');
            const description = title + ' (' + date + ')';
            if (row.kind !== 'damaged') {
                button(actions,'Restore',() => restore(row,description),'bmPrimary');
                button(actions,'Export',() => {
                    const data = load(row);
                    if (data) window.DeviceSave.save(data);
                });
            }
            button(actions,'Delete',() => {
                if (!confirm('Delete the private backup ' + description + '?')) return;
                if (bridge.remove(row.id)) {
                    render();
                    status('Private backup deleted.');
                } else status('Could not delete this backup.');
            },'bmDelete');
        }
        if (!list.childElementCount) node(list,'p','No backups in this view yet.');
    }
    function show() {
        if (!dialog) {
            dialog = node(document.body,'dialog');
            dialog.id = 'backupManager';
            dialog.setAttribute('aria-labelledby','bmTitle');
            const head = node(dialog,'header');
            node(head,'strong','Backup Manager').id = 'bmTitle';
            button(head,'Close',() => dialog.close());
            notice = node(dialog,'div','','bmNotice');
            notice.setAttribute('role','status');
            const body = node(dialog,'section');
            node(body,'p','Private copies are erased if you uninstall or clear app data. Export important saves or connect a folder.');
            const form = node(body,'form','','bmActions');
            nameInput = node(form,'input');
            nameInput.placeholder = 'Backup name';
            nameInput.maxLength = 60;
            nameInput.setAttribute('aria-label','Backup name');
            node(form,'button','Save now','bmPrimary').type = 'submit';
            form.addEventListener('submit',e => {
                e.preventDefault();
                if (!capture('manual',nameInput.value.trim())) return status('Could not save. Check export availability and free space.');
                nameInput.value = '';
                filter.value = '';
                render();
                status('Private backup saved.');
            });
            const details = node(body,'details');
            node(details,'summary','Automatic folder copies');
            folder = node(details,'div');
            filter = node(body,'select');
            filter.setAttribute('aria-label','Filter backups');
            node(filter,'option','All backups').value = '';
            for (const [value,text] of Object.entries(names)) {
                if (value !== 'damaged') node(filter,'option',text).value = value;
            }
            filter.addEventListener('change',render);
            list = node(body,'div');
            node(body,'small','Kept on this device: 8 automatic, 7 daily, 10 prestige, 3 import and 3 reset copies. Manual backups stay until deleted.');
            dialog.addEventListener('keydown',e => e.stopPropagation());
        }
        status('');
        refreshFolder();
        render();
        dialog.showModal();
        dialog.querySelector('section').scrollTop = 0;
    }

    window.addEventListener('backupfolder',refreshFolder);
    document.addEventListener('DOMContentLoaded',() => {
        guard('importGame','import','');
        guard('soft_reset','reset','Soft reset');
        guard('reset','reset','Hard reset');
        const open = button(document.createDocumentFragment(),'Backup Manager',show,'button');
        open.id = 'openBackupManager';
        function attach() {
            const local = document.getElementById('localImport');
            if (local && open.parentNode !== local.parentNode) local.parentNode.append(open);
        }
        attach();
        // Settings can be lazily mounted. Also allow recovery if a bad save prevents startup.
        document.addEventListener('click',() => { if (!open.isConnected) requestAnimationFrame(attach); });
        setTimeout(() => {
            attach();
            if (!open.isConnected && typeof window.exportGame !== 'function') document.body.append(open);
        },10000);
        schedule();
    });
})();
