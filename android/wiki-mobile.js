// The bundled wiki mounts its own menu and replaces the article on navigation.
// Reuse its localized labels, handlers and search index without modifying the wiki.
document.addEventListener('DOMContentLoaded', () => {
    'use strict';
    const bar = document.createElement('header');
    bar.id = 'wikiBar';
    bar.innerHTML = `
      <nav aria-label="Wiki controls">
        <a href="index.html" id="wikiReturn"><svg viewBox="0 0 24 24"><path d="M20 12H4m7-7-7 7 7 7"/></svg>Back to game</a>
        <button id="wikiBrowse"><svg viewBox="0 0 24 24"><path d="M3 5h18M3 12h18M3 19h18"/></svg>Browse</button>
        <button id="wikiSearch"><svg viewBox="0 0 24 24"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>Search</button>
      </nav>
      <div><button id="wikiTopic" title="Scroll to top">Evolve Wiki</button>
        <button id="wikiJump" hidden>On this page <svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></button>
      </div>`;
    document.body.prepend(bar);
    const menu = document.querySelector('#menu .menu-list');
    const content = document.querySelector('.mainContent');
    if (!menu || !content) return;
    const browse = bar.querySelector('#wikiBrowse');
    const search = bar.querySelector('#wikiSearch');
    const jump = bar.querySelector('#wikiJump');
    const topic = bar.querySelector('#wikiTopic');
    const choices = [...menu.children];
    const anchor = li => li.querySelector(':scope > a');
    const label = li => anchor(li).textContent.trim();
    const group = li => li.querySelector(':scope > ul');
    const sheet = document.createElement('aside');
    sheet.id = 'wikiSheet';
    sheet.hidden = true;
    sheet.setAttribute('aria-label','Wiki navigation');
    document.body.append(sheet);
    const heading = document.querySelector('#menu .menu-label').textContent;
    const add = (parent,tag,text) => {
        const el = document.createElement(tag);
        el.textContent = text;
        parent.append(el);
        return el;
    };
    const button = (parent,text,click) => {
        const el = add(parent,'button',text);
        el.addEventListener('click',click);
        return el;
    };
    const searchItem = choices[choices.length - 1];
    let active = choices.find(li => anchor(li).getAttribute('active') === 'true') || choices[0];
    if (group(active)) active = group(active).querySelector('a[active=true]')?.parentElement || active;
    // FAQ answers and release notes use a deep-link prefix without a submenu.
    const route = location.hash.slice(1).split('-');
    if (route[1] === 'faq') active = choices[1];
    if (route[1] === 'changelog') active = choices[choices.length - 2];
    let owner;
    let sections = [];
    for (const b of [browse,jump]) {
        b.setAttribute('aria-controls',sheet.id);
        b.setAttribute('aria-expanded','false');
    }
    function close() {
        if (!owner) return false;
        sheet.hidden = true;
        document.documentElement.classList.remove('wikiMenuOpen');
        document.getElementById('main').inert = false;
        owner.setAttribute('aria-expanded','false');
        owner = null;
        return true;
    }
    window.closeWikiMenu = close;
    document.addEventListener('keydown',e => { if (e.key === 'Escape') close(); });
    function open(trigger,title) {
        const same = trigger === owner;
        close();
        if (same) return false;
        owner = trigger;
        trigger.setAttribute('aria-expanded','true');
        document.documentElement.classList.add('wikiMenuOpen');
        document.getElementById('main').inert = true;
        sheet.replaceChildren();
        sheet.hidden = false;
        sheet.scrollTop = 0;
        const row = add(sheet,'div','');
        add(row,'strong',title);
        button(row,'Close',close);
        return true;
    }
    function go(li) {
        close();
        if (li !== active) {
            active = li;
            anchor(li).click();
        }
        window.scrollTo(0,0);
        if (li === searchItem) document.getElementById('searchInput')?.focus();
    }
    function directory(expanded) {
        if (!open(browse,heading)) return;
        for (const li of choices) {
            const ul = group(li);
            if (!ul) {
                button(sheet,label(li),() => go(li)).classList.toggle('here',li === active);
                continue;
            }
            const section = add(sheet,'details','');
            add(section,'summary',label(li));
            section.open = expanded ? li === expanded : li.contains(active);
            for (const child of ul.children) {
                button(section,label(child),() => go(child)).classList.toggle('here',child === active);
            }
            if (expanded === li) requestAnimationFrame(() => { sheet.scrollTop = section.offsetTop - 54; });
        }
    }
    browse.onclick = () => directory();
    search.onclick = () => go(searchItem);
    topic.onclick = () => { close(); window.scrollTo(0,0); };
    jump.onclick = () => {
        if (!open(jump,topic.textContent)) return;
        const filter = add(sheet,'input','');
        filter.type = 'search';
        filter.placeholder = 'Filter sections';
        filter.setAttribute('aria-label',filter.placeholder);
        const items = sections.map(([name,target]) => button(sheet,name,() => {
            close();
            target.scrollIntoView({block:'start'});
        }));
        const empty = add(sheet,'p','No matching sections');
        empty.hidden = true;
        filter.oninput = () => {
            const query = filter.value.toLocaleLowerCase().trim();
            for (const item of items) item.hidden = !item.textContent.toLocaleLowerCase().includes(query);
            empty.hidden = items.some(item => !item.hidden);
        };
    };

    function prepareSearch(input) {
        if (input.dataset.mobile) return;
        input.dataset.mobile = 'true';
        input.setAttribute('enterkeyhint','search');
        input.setAttribute('aria-label',label(searchItem));
        input.placeholder = 'Search the wiki';
        const note = add(input.closest('.infoBox'),'p','');
        note.id = 'wikiSearchNote';
        const report = () => {
            note.textContent = content.querySelector('.temp-indexer') ? 'Preparing search...' :
                !input.value ? 'Type a name or keyword. Regular expressions are supported.' :
                content.querySelector('[id^="searchResult-"] a') ? '' : 'No matching entries.';
        };
        input.addEventListener('input', e => {
            try { new RegExp(input.value,'i'); }
            catch (_) {
                e.stopPropagation();
                note.textContent = 'Check your search expression.';
                return;
            }
            requestAnimationFrame(report);
        });
        // The wiki indexes in the background. Repeat an early query after the last page.
        if (content.querySelector('.temp-indexer')) {
            const observer = new MutationObserver(() => {
                if (content.querySelector('.temp-indexer')) return;
                observer.disconnect();
                if (input.isConnected) input.dispatchEvent(new Event('input',{bubbles:true}));
            });
            observer.observe(content,{childList:true});
        }
        report();
    }
    function update() {
        const parent = active.parentElement.closest('li');
        topic.textContent = active === choices[0] ? heading :
            (parent ? label(parent) + ' / ' : '') + label(active);
        sections = [];
        jump.hidden = true;
        const input = content.querySelector('#searchInput');
        if (input) {
            prepareSearch(input);
            return;
        }
        if (content.querySelector(':scope > .title') && !content.querySelector('#wikiTopics')) {
            const grid = document.createElement('div');
            grid.id = 'wikiTopics';
            for (const li of choices.slice(1,-1)) {
                button(grid,label(li),() => group(li) ? directory(li) : go(li));
            }
            (content.querySelector('.paragraph.has-text-danger') || content.firstElementChild).after(grid);
        }
        for (const link of content.querySelectorAll('#sideContent a[href]')) {
            const target = document.getElementById(link.hash.split('-').slice(2).join('-'));
            if (target) sections.push([link.textContent.trim(),target]);
        }
        if (!sections.length) {
            for (const h of content.querySelectorAll('h2[id], h2.achievements')) {
                sections.push([h.textContent.trim(),h]);
            }
        }
        jump.hidden = sections.length === 0;
    }
    update();
    new MutationObserver(update).observe(content,{childList:true});

    // Desktop cross-references expect a new tab. A hash-only change would
    // leave the old article mounted in this single WebView.
    content.addEventListener('click',e => {
        const link = e.target.closest('a[href]');
        if (!link || link.origin !== location.origin || link.pathname !== location.pathname || !link.hash) return;
        e.preventDefault();
        const route = link.hash.split('-');
        const target = document.getElementById(route.slice(2).join('-'));
        if (target && route.slice(0,2).join('-') === location.hash.split('-').slice(0,2).join('-')) {
            target.scrollIntoView({block:'start'});
        } else {
            history.replaceState(null,'',link.hash);
            location.reload();
        }
    });
});
