/**
 * @file Udgifter i Budget: skriv dine udgifter ind (beløb, dato, kategori og en kort note), og se
 * under "Denne måned", hvor meget af hver kategoris budget der er brugt. Et tryk på en kategori
 * viser månedens udgifter i den; hver kan rettes eller slettes (med fortryd).
 *
 * Faste udgifter (husleje, abonnementer, forsikring ...) skrives ikke ind: en budgetpost, der er
 * sat til "fast", tæller med som brugt den 1. i hver måned. De står samlet under "Faste udgifter",
 * hvor beløbet kan rettes for én måned, eller udgiften springes over.
 *
 * Udgifterne gemmes i localStorage under 'budgetExpenses' som en liste af
 * {id, date:'YYYY-MM-DD', cat, amount, note}. En fast udgift har desuden {fixed:<postens id>} og
 * evt. edited/skipped. De kommer med i backupfilen og flettes på id, når en fil hentes (sync.js).
 * Kategorierne er budgettets egne (budget.js), og beregningerne ligger i calc.js (monthSpending,
 * syncFixedExpenses, expensesInMonth, budgetUse). Indlæses efter budget.js.
 */

const EXPENSES_KEY = 'budgetExpenses';
// Den kategori, der sidst blev brugt, er valgt i næste udgift. Kun en bekvemmelighed på enheden.
const LAST_EXPENSE_CAT_KEY = 'budgetLastExpenseCat';
// Tippet om faste udgifter er lukket. Kun en bekvemmelighed på enheden.
const FIXED_TIP_KEY = 'budgetFixedTipHidden';
// Kategorier, hvor regningerne plejer at være de samme hver måned: deres poster er valgt fra start i "Vælg faste udgifter".
const SUGGESTED_FIXED_CATEGORIES = ['catBolig', 'catForsikring', 'catForbrug', 'catTelefoni', 'catGaeld', 'catAbonnementer'];

/** Den måned, "Denne måned" viser ('YYYY-MM'). */
let spendMonth = monthOf(todayIso());
/** Den måned, der var den aktuelle, da kortet sidst blev tegnet. */
let spendCurrent = spendMonth;

const DK_ORE = new Intl.NumberFormat('da-DK', {minimumFractionDigits:2, maximumFractionDigits:2});

/** Én udgifts beløb: hele kroner som "3.500", med øre som "12,50". Summerne vises i hele kroner. */
function expenseKr(amount){
    const n = Number(amount) || 0;
    return Number.isInteger(n) ? DK.format(n) : DK_ORE.format(n);
}

/** @returns {{id:string, date:string, cat:string, amount:number, note?:string}[]} */
function loadExpenses(){
    try{
        const list = JSON.parse(localStorage.getItem(EXPENSES_KEY) || '[]');
        return Array.isArray(list) ? list : [];
    } catch(e){ return []; }
}

/** @param {{id:string, date:string, cat:string, amount:number, note?:string}[]} list */
function saveExpenses(list){
    localStorage.setItem(EXPENSES_KEY, JSON.stringify(list));
}

/** Et id, der begynder med tidspunktet, så udgifter fra samme dag kan sorteres efter, hvornår de blev lavet. */
function newExpenseId(){
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

/**
 * Fylder de faste udgifter ind (også i måneder, appen ikke var åben) og lader denne måneds følge
 * budgettet (syncFixedExpenses i calc.js). Gemmer kun, når noget er ændret.
 */
function syncFixed(){
    const next = syncFixedExpenses({items: loadBudgetItems(), expenses: loadExpenses(), month: monthOf(todayIso())});
    if(next) saveExpenses(next);
}

/** '2026-12' -> 'december 2026' */
function monthLabel(month){
    const [y, m] = month.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString('da-DK', {month:'long', year:'numeric'});
}

/** '2026-12' -> 'december' (i år) eller 'december 2025' (et andet år) */
function monthName(month){
    const [y, m] = month.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString('da-DK', y === new Date().getFullYear() ? {month:'long'} : {month:'long', year:'numeric'});
}

const capitalize = text => text.charAt(0).toUpperCase() + text.slice(1);

/** @returns {{id:string, label:string, color:string}} kategorien, eller en "Ukendt kategori" for en, der er slettet */
function expenseCategory(catId){
    return getBudgetCategories().find(c => c.id === catId) || {id:catId, label:'Ukendt kategori', color:'var(--neutral-series)', unknown:true};
}

/** Et lille advarselsikon (trekant med udråbstegn) ved "over budget". */
function warningIcon(){
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('class', 'spend-icon');
    svg.setAttribute('aria-hidden', 'true');
    [['path', {d:'M8 1.6 15 14H1L8 1.6Z', fill:'none', stroke:'currentColor', 'stroke-width':'1.6', 'stroke-linejoin':'round'}],
     ['path', {d:'M8 6v3.6', stroke:'currentColor', 'stroke-width':'1.6', 'stroke-linecap':'round'}],
     ['circle', {cx:'8', cy:'11.8', r:'0.95', fill:'currentColor'}]].forEach(([tag, attrs]) => {
        const node = document.createElementNS(NS, tag);
        Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
        svg.append(node);
    });
    return svg;
}

/** "Gentag"-ikonet (to pile i en ring) ved faste udgifter. */
function repeatIcon(){
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    Object.entries({viewBox:'0 0 16 16', fill:'none', stroke:'currentColor', 'stroke-width':'1.6', 'stroke-linecap':'round', 'stroke-linejoin':'round', 'aria-hidden':'true'})
        .forEach(([k, v]) => svg.setAttribute(k, v));
    ['M2.6 7.2A5.5 5.5 0 0 1 12.3 4', 'M12.6 1.4v2.9H9.7', 'M13.4 8.8A5.5 5.5 0 0 1 3.7 12', 'M3.4 14.6v-2.9h2.9'].forEach(d => {
        const path = document.createElementNS(NS, 'path');
        path.setAttribute('d', d);
        svg.append(path);
    });
    return svg;
}

/** Mærket "Fast" ved en fast udgift i en kategoris liste. */
function fixedTag(){
    return el('span', {className:'fixed-tag'}, [repeatIcon(), 'Fast']);
}

/**
 * Bjælken og teksten under den for én kategori i en måned: "680 kr. tilbage · 82 %",
 * "340 kr. over budget" eller "Intet budget i kategorien". Over budget har et ikon og en tekst,
 * ikke kun en farve. Den del, der er faste udgifter (use.fixed), står i en dæmpet farve først i
 * bjælken - og uden måned står der også "heraf 600 kr. fast" i teksten.
 * @param {ReturnType<typeof budgetUse> & {fixed?:number}} use
 * @param {string} [month] med måneden i teksten ("680 kr. tilbage i december")
 * @returns {{bar:HTMLElement, note:HTMLElement, isOver:boolean}}
 */
function budgetUseParts(use, month, unknown = use.unknown){
    const isOver = use.state === 'over' || use.state === 'nobudget';
    const width = use.share === null ? (use.spent > 0 ? 100 : 0) : Math.min(100, use.share * 100);
    const fixedWidth = use.fixed > 0 && use.spent > 0 ? width * Math.min(1, use.fixed / use.spent) : 0;
    const fill = (w, cls) => el('div', {className:'spend-fill' + cls, attrs:{style:`width:${w.toFixed(1)}%`}});
    const bar = el('div', {className:'spend-bar' + (fixedWidth ? ' is-split' : ''), attrs:{'aria-hidden':'true'}}, fixedWidth
        ? [fill(fixedWidth, ' is-fixed'), ...(width - fixedWidth > 0.05 ? [fill(width - fixedWidth, '')] : [])]
        : [fill(width, '')]);
    const inMonth = month ? ` i ${monthName(month)}` : '';
    // Regnet i hele kroner, som tallene vises, så "brugt" og "tilbage" altid giver budgettet.
    const left = Math.round(use.budget) - Math.round(use.spent);
    const note = el('span', {className:'spend-note'},
        unknown ? [warningIcon(), month ? 'Kategorien er slettet. Tryk på en udgift for at flytte den.' : 'Kategorien er slettet. Tryk for at flytte udgifterne.']
        : use.state === 'over' ? [warningIcon(), `${DK.format(-left)} kr. over budget`]
        : use.state === 'nobudget' ? [warningIcon(), 'Intet budget i kategorien']
        : use.state === 'full' ? ['Hele budgettet er brugt']
        : use.budget > 0 ? [`${DK.format(left)} kr. tilbage${inMonth} · ${Math.round(use.share * 100)} %`]
        : ['Intet budget i kategorien']);
    if(use.fixed > 0 && !month) note.append(` · heraf ${DK.format(use.fixed)} kr. fast`);
    return {bar, note, isOver};
}

/**
 * Bjælken for hele måneden: de faste udgifter i en dæmpet farve og det, man selv har skrevet ind,
 * i accentfarven - med en forklaring under. Hele bjælken er budgettet (eller det brugte, hvis det er mere).
 * @param {ReturnType<typeof monthSpending>} m
 * @param {boolean} [withLeft] "Tilbage" med i forklaringen
 * @returns {HTMLElement}
 */
function spendSplit(m, withLeft = false){
    const scale = Math.max(m.budget, m.spent) || 1;
    const typed = Math.max(0, m.spent - m.fixed.spent);
    const width = v => `width:${(v / scale * 100).toFixed(1)}%`;
    const left = Math.round(m.budget) - Math.round(m.spent);
    const key = (cls, label, value) => el('span', {className: cls}, [
        cls ? el('i', {attrs:{'aria-hidden':'true'}}) : '', label + ' ', el('b', {textContent: DK.format(value) + ' kr.'})]);
    return el('div', {className:'spend-split'}, [
        el('div', {className:'spend-split-bar', attrs:{'aria-hidden':'true'}}, [
            ...(m.fixed.spent > 0 ? [el('i', {className:'is-fixed', attrs:{style: width(m.fixed.spent)}})] : []),
            ...(typed > 0 ? [el('i', {className:'is-typed', attrs:{style: width(typed)}})] : [])
        ]),
        el('p', {className:'spend-split-legend'}, [
            ...(m.fixed.spent > 0 ? [key('is-fixed', 'Faste', m.fixed.spent)] : []),
            key('is-typed', 'Skrevet ind', typed),
            ...(withLeft && m.budget > 0 ? [left >= 0 ? key('', 'Tilbage', left) : key('is-over', 'Over budget', -left)] : [])
        ])
    ]);
}

/** Har budgettet poster med et beløb, og er ingen af dem faste endnu? Så vises tippet om faste udgifter. */
function fixedTipWanted(){
    try{ if(localStorage.getItem(FIXED_TIP_KEY)) return false; } catch(e){ /* vis tippet */ }
    const all = Object.values(loadBudgetItems()).flat();
    return all.some(item => fixedMonthlyAmount(item) > 0) && !all.some(item => item.fixed);
}

/** "Spar tastearbejdet ...": et lille tip i "Denne måned", indtil man har valgt faste udgifter (eller lukket det). */
function fixedTip(){
    const hide = () => {
        try{ localStorage.setItem(FIXED_TIP_KEY, '1'); } catch(e){ /* kun en bekvemmelighed */ }
        renderSpending();
    };
    return el('div', {className:'spend-tip'}, [
        el('span', {className:'spend-fixed-icon'}, [repeatIcon()]),
        el('p', {textContent:'Spar tastearbejdet: lad husleje, abonnementer og andre faste regninger tælle med af sig selv hver måned.'}),
        el('button', {className:'link-btn', type:'button', textContent:'Vælg faste udgifter', onclick: openFixedChooser}),
        el('button', {className:'spend-tip-close', type:'button', textContent:'×', attrs:{'aria-label':'Skjul tippet om faste udgifter', title:'Skjul'}, onclick: hide})
    ]);
}

/** "3.120 af 3.800 kr." - eller kun "450 kr." uden budget. */
function spentOfText(use){
    return use.budget > 0
        ? [el('strong', {textContent: DK.format(use.spent)}), ` af ${DK.format(use.budget)} kr.`]
        : [el('strong', {textContent: DK.format(use.spent) + ' kr.'})];
}

/**
 * Tegner "Denne måned": månedens forbrug, én række pr. kategori med udgifter, man har skrevet ind,
 * og de faste udgifter samlet i én række nederst.
 */
function renderSpending(){
    const current = monthOf(todayIso());
    // Står appen åben ind i en ny måned, følger "Denne måned" med - medmindre man selv har bladret væk.
    if(current !== spendCurrent){
        if(spendMonth === spendCurrent) spendMonth = current;
        spendCurrent = current;
    }
    syncFixed();
    const expenses = loadExpenses();
    const m = monthSpending({categories: getBudgetCategories(), items: loadBudgetItems(), expenses, month: spendMonth});
    const months = expenses.map(e => monthOf(e.date));

    const isCurrent = spendMonth === current;
    document.getElementById('spendTitle').textContent = isCurrent ? 'Denne måned' : capitalize(monthLabel(spendMonth));
    document.getElementById('spendMonth').replaceChildren(isCurrent
        ? capitalize(monthLabel(spendMonth))
        : el('button', {className:'link-btn', type:'button', textContent:'Til denne måned', onclick: () => showSpendMonth(current)}));
    document.getElementById('spendPrev').disabled = !months.some(mo => mo < spendMonth);
    document.getElementById('spendNext').disabled = !(spendMonth < current || months.some(mo => mo > spendMonth));

    const summary = document.getElementById('spendSummary');
    if(!m.count){
        summary.replaceChildren(el('p', {className:'spend-empty', textContent: isCurrent
            ? `Ingen udgifter i ${monthName(spendMonth)} endnu. Tilføj dem, når du har brugt penge, så kan du se, hvor meget af budgettet der er brugt i hver kategori.`
            : `Ingen udgifter i ${monthLabel(spendMonth)}.`}));
    } else {
        const sub = [m.budget > 0 ? `brugt af ${DK.format(m.budget)} kr. i budgettet` : 'brugt'];
        // Med de faste udgifter talt med giver "tilbage" mening for hele måneden.
        const left = Math.round(m.budget) - Math.round(m.spent);
        if(m.fixed.spent > 0 && m.budget > 0) sub.push(left >= 0 ? ` · ${DK.format(left)} kr. tilbage` : ` · ${DK.format(-left)} kr. over`);
        if(m.over) sub.push(' · ', el('span', {className:'is-over', textContent:`${m.over} ${m.over === 1 ? 'kategori' : 'kategorier'} over`}));
        summary.replaceChildren(
            el('p', {className:'spend-total', textContent: DK.format(m.spent) + ' kr.'}),
            el('p', {className:'spend-total-sub'}, sub),
            ...(m.fixed.spent > 0 ? [spendSplit(m)] : []));
    }
    if(isCurrent && fixedTipWanted()) summary.append(fixedTip());

    document.getElementById('spendList').replaceChildren(...m.rows.map(row => {
        const cat = expenseCategory(row.catId);
        const {bar, note, isOver} = budgetUseParts(row);
        return el('button', {className:'spend-row' + (isOver ? ' is-over' : ''), type:'button', onclick: () => openCategoryMonthDialog(row.catId, spendMonth),
            attrs:{'aria-haspopup':'dialog'}}, [
            el('i', {className:'spend-dot', attrs:{style:`background:${cat.color}`, 'aria-hidden':'true'}}),
            el('span', {className:'spend-name', textContent: cat.label}),
            el('span', {className:'spend-of'}, spentOfText(row)),
            bar,
            note
        ]);
    }));

    // De faste udgifter samlet i én række: alle månedens, også dem i kategorierne ovenfor.
    const fixedCount = m.fixed.count + m.fixed.skipped;
    document.getElementById('spendFixed').replaceChildren(...(fixedCount ? [
        el('button', {className:'spend-fixed', type:'button', onclick: () => openFixedMonthDialog(spendMonth), attrs:{'aria-haspopup':'dialog'}}, [
            el('span', {className:'spend-fixed-icon'}, [repeatIcon()]),
            el('span', {className:'spend-fixed-name', textContent:'Faste udgifter'}),
            el('span', {className:'spend-fixed-sum'}, [
                el('span', {textContent: DK.format(m.fixed.spent) + ' kr.'}),
                el('span', {className:'spend-fixed-go', textContent:'›', attrs:{'aria-hidden':'true'}})
            ]),
            el('span', {className:'spend-fixed-sub', textContent: `${m.fixed.count} talt med` + (m.fixed.skipped ? ` · ${m.fixed.skipped} sprunget over` : '')})
        ])
    ] : []));
    if(typeof renderOverviewSpend === 'function' && document.body.dataset.section === 'overview') renderOverviewSpend();
}

/** Viser en anden måned i "Denne måned". */
function showSpendMonth(month){
    spendMonth = month;
    renderSpending();
}

/** ‹ og ›: forrige eller næste måned. */
function stepSpendMonth(dir){
    showSpendMonth(shiftMonth(spendMonth, dir));
}

/**
 * Dialogen til en ny udgift eller til at rette en: et stort beløb øverst, kategori, dato og en
 * valgfri note. Under kategorien står, hvor meget der er brugt i kategorien i måneden, og hvad
 * det bliver med denne udgift.
 * @param {object} [opts]
 * @param {string} [opts.catId] kategorien, der er valgt fra start (ellers den sidst brugte)
 * @param {string} [opts.date] datoen fra start (ellers i dag)
 * @param {{id:string, date:string, cat:string, amount:number, note?:string}} [opts.expense] udgiften, der rettes
 * @param {() => void} [opts.onChange] kaldes, når udgiften er gemt eller slettet
 */
function openExpenseDialog({catId, date, expense, onChange} = {}){
    const cats = getBudgetCategories();
    const last = localStorage.getItem(LAST_EXPENSE_CAT_KEY);
    const initialCat = expense?.cat || catId || (cats.some(c => c.id === last) ? last : (cats.find(c => c.id === 'catMad') || cats[0]).id);

    const amount = el('input', {type:'number', className:'number-input expense-amount-input', id:'expenseAmount', min:0, step:1, placeholder:'0',
        value: expense ? String(expense.amount) : '', attrs:{'data-amount':'', 'aria-describedby':'expenseAmountError'}});
    const amountError = el('div', {className:'field-error', id:'expenseAmountError', attrs:{role:'alert'}});
    const category = el('select', {className:'number-input', attrs:{'aria-describedby':'expenseStatus'}}, [
        // En udgift i en kategori, der er slettet, kan flyttes til en anden.
        ...(cats.some(c => c.id === initialCat) ? [] : [el('option', {value:initialCat, textContent:'Ukendt kategori', selected:true})]),
        ...BUDGET_GROUPS.map(g => el('optgroup', {label:g.label}, cats.filter(c => c.group === g.id)
            .map(c => el('option', {value:c.id, textContent:c.label, selected: c.id === initialCat}))))
    ]);
    const dateInput = el('input', {type:'date', className:'number-input', value: expense?.date || date || todayIso(), attrs:{'aria-describedby':'expenseDateError'}});
    const dateError = el('div', {className:'field-error', id:'expenseDateError', attrs:{role:'alert'}});
    const note = el('input', {type:'text', className:'number-input', value: expense?.note || '', maxLength: NOTE_MAX_LENGTH, placeholder:'Fx Netto', autocomplete:'off'});
    const status = el('div', {className:'expense-status', id:'expenseStatus', attrs:{'aria-live':'polite'}});

    let typed = expense ? Number(expense.amount) || 0 : 0;   // beløbet, også mens der står et regnestykke
    /** "Brugt i december: 3.120 af 3.800 kr. → 3.365 kr. med denne" */
    function refreshStatus(){
        const day = normalizeDate(dateInput.value);
        if(!day){ status.textContent = ''; return; }
        const month = monthOf(day);
        const others = loadExpenses().filter(e => e.id !== expense?.id);
        const spent = spentByCategory(others, month)[category.value] || 0;
        const budget = categoryTotal(loadBudgetItems(), category.value);
        const after = budgetUse(spent + typed, budget);
        const withThis = typed > 0 ? ` → ${DK.format(spent + typed)} kr. med denne` : '';
        status.textContent = budget > 0
            ? `Brugt i ${monthName(month)}: ${DK.format(spent)} af ${DK.format(budget)} kr.${withThis}${typed > 0 && after.state === 'over' ? ' – over budget' : ''}`
            : `Intet budget i kategorien. Brugt i ${monthName(month)}: ${DK.format(spent)} kr.${withThis}`;
        status.classList.toggle('is-over', typed > 0 && (after.state === 'over' || after.state === 'nobudget'));
    }
    amount.addEventListener('input', () => { typed = parseFloat(amount.value) || 0; amountError.textContent = ''; amount.removeAttribute('aria-invalid'); refreshStatus(); });
    amount.addEventListener('calcpreview', e => { typed = e.detail.value; amountError.textContent = ''; amount.removeAttribute('aria-invalid'); refreshStatus(); });
    category.addEventListener('change', refreshStatus);
    dateInput.addEventListener('input', () => { dateError.textContent = ''; dateInput.removeAttribute('aria-invalid'); refreshStatus(); });
    refreshStatus();

    const content = el('div', {}, [
        el('div', {className:'expense-amount'}, [
            el('label', {htmlFor:'expenseAmount', textContent:'Beløb'}),
            el('div', {className:'expense-amount-row'}, [amount, el('span', {className:'expense-amount-unit', textContent:'kr.', attrs:{'aria-hidden':'true'}})]),
            amountError
        ]),
        el('div', {className:'expense-fields'}, [
            fieldEl('Kategori', category, [status], 'field-wide'),
            fieldEl('Dato', dateInput, [dateError]),
            fieldEl('Note (valgfri)', note)
        ])
    ]);

    function save(){
        if(!commitNumberInput(amount)){ amount.focus(); return false; }   // et regnestykke, der ikke kan regnes ud
        const value = Math.round((parseFloat(amount.value) || 0) * 100) / 100;
        const day = normalizeDate(dateInput.value);
        if(!(value > 0)){
            amountError.textContent = 'Skriv, hvor meget du har brugt.';
            amount.setAttribute('aria-invalid', 'true');
            amount.focus();
            return false;
        }
        if(!day){
            dateError.textContent = 'Vælg en gyldig dato.';
            dateInput.setAttribute('aria-invalid', 'true');
            dateInput.focus();
            return false;
        }
        const saved = {id: expense?.id || newExpenseId(), date: day, cat: category.value, amount: value};
        const text = cleanNote(note.value);
        if(text) saved.note = text;
        const list = loadExpenses();
        const index = expense ? list.findIndex(e => e.id === expense.id) : -1;
        if(index >= 0) list[index] = saved; else list.push(saved);
        saveExpenses(list);
        try{ localStorage.setItem(LAST_EXPENSE_CAT_KEY, saved.cat); } catch(e){ /* kun en bekvemmelighed */ }
        spendMonth = monthOf(day);    // vis måneden, udgiften kom i
        renderSpending();
        onChange?.();
        if(!expense){
            notify(`${expenseKr(value)} kr. er lagt i ${expenseCategory(saved.cat).label}.`, {actionLabel:'Fortryd', onAction: () => {
                saveExpenses(loadExpenses().filter(e => e.id !== saved.id));
                renderSpending();
                onChange?.();
            }});
        }
    }

    const actions = [{label:'Annullér', variant:'secondary'}, {label: expense ? 'Gem' : 'Gem udgift', variant:'primary', onClick: save}];
    if(expense) actions.unshift({label:'Slet', variant:'danger', onClick: () => { deleteExpense(expense.id, onChange); }});
    const handle = openDialog({title: expense ? 'Ret udgift' : 'Ny udgift', content, actions});
    handle.dialog.classList.add('expense-dialog');
    if(!expense) amount.focus();
    return handle;
}

/**
 * Sletter en udgift - med fortryd.
 * @param {string} id
 * @param {() => void} [onChange] kaldes efter sletningen og efter en fortrydelse
 */
function deleteExpense(id, onChange){
    const list = loadExpenses();
    const index = list.findIndex(e => e.id === id);
    if(index < 0) return;
    const [removed] = list.splice(index, 1);
    saveExpenses(list);
    renderSpending();
    onChange?.();
    notify(`Udgiften på ${expenseKr(removed.amount)} kr. er slettet.`, {actionLabel:'Fortryd', onAction: () => {
        const again = loadExpenses();
        if(again.some(e => e.id === removed.id)) return;
        again.splice(Math.min(index, again.length), 0, removed);
        saveExpenses(again);
        renderSpending();
        onChange?.();
    }});
}

/**
 * Dialogen for én kategori i en måned: brugt i forhold til budgettet og alle udgifterne, nyeste
 * først. Et tryk på en udgift retter den; × sletter den (med fortryd).
 * @param {string} catId
 * @param {string} month 'YYYY-MM'
 */
function openCategoryMonthDialog(catId, month){
    const cat = expenseCategory(catId);
    const body = el('div', {className:'cat-month'});

    function render(){
        const list = expensesInMonth(loadExpenses(), month, catId);
        const counted = list.filter(e => !e.skipped);
        const sum = rows => rows.reduce((total, e) => total + (parseFloat(e.amount) || 0), 0);
        const use = {...budgetUse(sum(counted), cat.unknown ? 0 : categoryTotal(loadBudgetItems(), catId)), fixed: sum(counted.filter(e => e.fixed))};
        const {bar, note, isOver} = budgetUseParts(use, month, cat.unknown);
        body.classList.toggle('is-over', isOver);
        body.replaceChildren(
            el('div', {className:'cat-month-head'}, [
                el('strong', {textContent: DK.format(use.spent) + ' kr.'}),
                use.budget > 0 ? el('span', {textContent:`af ${DK.format(use.budget)} kr.`}) : ''
            ]),
            bar, note,
            list.length
                ? el('ul', {className:'expense-list'}, list.map(e => e.fixed
                    // En fast udgift: ingen ✕ (den kommer fra budgettet), men et tryk retter den eller springer den over.
                    ? el('li', {className:'expense-item' + (e.skipped ? ' is-skipped' : '')}, [
                        el('button', {className:'expense-edit', type:'button', attrs:{'aria-haspopup':'dialog',
                            'aria-label':`Ret fast udgift: ${e.note || 'uden navn'}, ${e.skipped ? 'sprunget over' : expenseKr(e.amount) + ' kr.'}`},
                            onclick: () => openFixedExpenseDialog(e, render)}, [
                            el('span', {className:'expense-date', textContent: expenseDay(e.date)}),
                            el('span', {className:'expense-text'}, [el('span', {className:'expense-text-name', textContent: e.note || 'Uden navn'}), fixedTag()]),
                            el('span', {className:'expense-sum', textContent: e.skipped ? 'Sprunget over' : expenseKr(e.amount) + ' kr.'})
                        ]),
                        el('span', {className:'icon-remove is-placeholder', attrs:{'aria-hidden':'true'}})
                    ])
                    : el('li', {className:'expense-item'}, [
                    el('button', {className:'expense-edit', type:'button', attrs:{'aria-label':`Ret udgift: ${formatDanishDate(e.date)}, ${e.note || 'uden note'}, ${expenseKr(e.amount)} kr.`},
                        onclick: () => openExpenseDialog({expense:e, onChange: render})}, [
                        el('span', {className:'expense-date', textContent: expenseDay(e.date)}),
                        el('span', {className:'expense-text' + (e.note ? '' : ' is-empty'), textContent: e.note || 'Uden note'}),
                        el('span', {className:'expense-sum', textContent: expenseKr(e.amount) + ' kr.'})
                    ]),
                    el('button', {className:'icon-remove', type:'button', textContent:'✕',
                        attrs:{'aria-label':`Slet udgift: ${formatDanishDate(e.date)}, ${e.note || 'uden note'}`},
                        onclick: () => deleteExpense(e.id, render)})
                ])))
                : el('p', {className:'empty-note expense-none', textContent:`Ingen udgifter i ${monthLabel(month)}.`}),
            cat.unknown ? '' : el('button', {className:'btn btn-secondary', type:'button', textContent:'+ Tilføj udgift',
                onclick: () => openExpenseDialog({catId, date: defaultDateIn(month), onChange: render})})
        );
    }

    render();
    openDialog({
        title: `${cat.label} · ${monthName(month)}`,
        content: body,
        actions: [{label:'Færdig', variant:'primary'}]
    });
}

/** '2026-12-03' -> '3. dec.' */
function expenseDay(iso){
    const d = new Date(iso + 'T00:00:00');
    return isNaN(d) ? iso : d.toLocaleDateString('da-DK', {day:'numeric', month:'short'});
}

/** Datoen, en ny udgift får i en måned: i dag i denne måned, ellers månedens sidste dag. */
function defaultDateIn(month){
    return monthOf(todayIso()) === month ? todayIso() : lastDayOf(month);
}

/** '2026-11' -> '2026-11-30' */
function lastDayOf(month){
    const [y, m] = month.split('-').map(Number);
    return `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
}

/** "+ Tilføj udgift" i "Denne måned": datoen følger den viste måned. */
function openExpenseDialogForMonth(){
    return openExpenseDialog({date: defaultDateIn(spendMonth)});
}

// ==== Faste udgifter ====

/** 12 -> 'pr. år' (som i budgettets "Hvor ofte") */
function freqLabel(months){
    return (BUDGET_FREQUENCIES.find(f => f.months === months) || {label:`hver ${months}. måned`}).label;
}

/**
 * Springer en fast udgift over i dens måned - eller medregner den igen.
 * @param {string} id
 * @param {boolean} skipped
 */
function setFixedSkipped(id, skipped){
    const list = loadExpenses();
    const index = list.findIndex(e => e.id === id);
    if(index < 0) return;
    const next = {...list[index]};
    if(skipped) next.skipped = true; else delete next.skipped;
    list[index] = next;
    saveExpenses(list);
    renderSpending();
}

/**
 * "Faste udgifter · december": månedens faste udgifter, grupperet efter kategori. Et tryk på en
 * retter beløbet for måneden eller springer den over; en, der er sprunget over, kan medregnes igen.
 * @param {string} month 'YYYY-MM'
 */
function openFixedMonthDialog(month){
    const body = el('div', {className:'fixed-month'});
    const mn = monthName(month);

    /** Én fast udgift: navn, evt. en linje under ("1.200 kr. pr. år", "Rettet i december"), og beløbet. */
    function line(e, items){
        const name = e.note || 'Uden navn';
        if(e.skipped) return el('div', {className:'fixed-line is-skipped'}, [
            el('span', {className:'fixed-line-text'}, [
                el('span', {className:'fixed-line-name', textContent: name}),
                el('span', {className:'fixed-line-sub', textContent:`Sprunget over i ${mn}`})
            ]),
            el('button', {className:'btn btn-secondary btn-sm', type:'button', textContent:'Medregn', attrs:{'aria-label':`Medregn ${name} i ${mn}`},
                onclick: () => { setFixedSkipped(e.id, false); render(); }})
        ]);
        const found = findFixedItem(items, e.fixed);
        const freq = found ? parseFloat(found.item.freq) || 1 : 1;
        const sub = e.edited
            ? (found ? `Rettet i ${mn} · budget ${DK.format(fixedMonthlyAmount(found.item))} kr.` : `Rettet i ${mn}`)
            : freq > 1 ? `${DK.format(parseFloat(found.item.amount) || 0)} kr. ${freqLabel(freq)}` : '';
        return el('button', {className:'fixed-line', type:'button', attrs:{'aria-haspopup':'dialog'}, onclick: () => openFixedExpenseDialog(e, render)}, [
            el('span', {className:'fixed-line-text'}, [
                el('span', {className:'fixed-line-name', textContent: name}),
                ...(sub ? [el('span', {className:'fixed-line-sub' + (e.edited ? ' is-changed' : ''), textContent: sub})] : [])
            ]),
            el('span', {className:'fixed-line-sum', textContent: expenseKr(e.amount) + ' kr.'}),
            el('span', {className:'fixed-line-go', textContent:'›', attrs:{'aria-hidden':'true'}})
        ]);
    }

    function render(){
        const items = loadBudgetItems();
        const cats = getBudgetCategories();
        const list = loadExpenses().filter(e => e.fixed && monthOf(e.date) === month);
        if(!list.length){
            body.replaceChildren(el('p', {className:'empty-note', textContent:`Ingen faste udgifter i ${monthLabel(month)}.`}));
            return;
        }
        const counted = list.filter(e => !e.skipped);
        // Kategorierne i budgettets rækkefølge, og i hver kategori posterne i budgettets rækkefølge.
        const catPlace = id => { const i = cats.findIndex(c => c.id === id); return i < 0 ? cats.length : i; };
        const itemPlace = e => { const i = (items[e.cat] || []).findIndex(item => item.id === e.fixed); return i < 0 ? Infinity : i; };
        const groups = [...new Set(list.map(e => e.cat))].sort((a, b) => catPlace(a) - catPlace(b));
        body.replaceChildren(
            el('div', {className:'fixed-head'}, [
                el('strong', {textContent: DK.format(counted.reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0)) + ' kr.'}),
                el('span', {textContent:`${counted.length} af ${list.length} talt med`})
            ]),
            el('p', {className:'fixed-intro', textContent:`Talt med som brugt den 1. ${mn}. Tryk på en, hvis beløbet er anderledes i ${mn} – fx en højere elregning – eller hvis den skal springes over.`}),
            ...groups.map(catId => {
                const cat = expenseCategory(catId);
                return el('section', {className:'fixed-group', attrs:{'aria-label': cat.label}}, [
                    el('div', {className:'fixed-group-label', attrs:{'aria-hidden':'true'}}, [el('i', {attrs:{style:`background:${cat.color}`}}), cat.label]),
                    el('ul', {className:'fixed-list'}, list.filter(e => e.cat === catId).sort((a, b) => itemPlace(a) - itemPlace(b))
                        .map(e => el('li', {}, [line(e, items)])))
                ]);
            })
        );
    }

    render();
    const {result} = openDialog({
        title: `Faste udgifter · ${mn}`,
        content: body,
        actions: [{label:'Vælg faste udgifter', variant:'secondary', value:'choose'}, {label:'Færdig', variant:'primary'}]
    });
    result.then(value => { if(value === 'choose') openFixedChooser(); });
}

/**
 * Retter en fast udgift for én måned: et andet beløb (fx en højere elregning), eller spring den
 * over. Budgettet ændres ikke - næste måned tæller budgettets beløb igen. Gemmes budgettets eget
 * beløb, følger udgiften budgettet igen.
 * @param {{id:string, date:string, cat:string, amount:number, note?:string, fixed:string, edited?:boolean, skipped?:boolean}} expense
 * @param {() => void} [onChange] kaldes, når udgiften er ændret
 */
function openFixedExpenseDialog(expense, onChange){
    const month = monthOf(expense.date);
    const mn = monthName(month);
    const found = findFixedItem(loadBudgetItems(), expense.fixed);
    const planned = found ? fixedMonthlyAmount(found.item) : null;
    const cat = expenseCategory(expense.cat);
    const name = expense.note || 'Fast udgift';

    const amount = el('input', {type:'number', className:'number-input expense-amount-input', id:'fixedAmount', min:0, step:1, placeholder:'0',
        value: String(expense.skipped && planned !== null ? planned : expense.amount), attrs:{'data-amount':'', 'aria-describedby':'fixedAmountError'}});
    const amountError = el('div', {className:'field-error', id:'fixedAmountError', attrs:{role:'alert'}});
    amount.addEventListener('input', () => { amountError.textContent = ''; amount.removeAttribute('aria-invalid'); });
    // "... og det tæller med igen fra januar" - næste måned, uden årstal, også hen over nytår.
    const again = month === monthOf(todayIso()) ? `, og det tæller med igen fra ${monthLabel(shiftMonth(month, 1)).split(' ')[0]}` : '';

    function toggleSkip(){
        const skip = !expense.skipped;
        setFixedSkipped(expense.id, skip);
        onChange?.();
        handle.close();
        if(skip) notify(`${name} er sprunget over i ${mn}.`, {actionLabel:'Fortryd', onAction: () => {
            setFixedSkipped(expense.id, false);
            onChange?.();
        }});
    }

    const content = el('div', {}, [
        el('div', {className:'expense-amount'}, [
            el('label', {htmlFor:'fixedAmount', textContent:`Beløb i ${mn}`}),
            el('div', {className:'expense-amount-row'}, [amount, el('span', {className:'expense-amount-unit', textContent:'kr.', attrs:{'aria-hidden':'true'}})]),
            amountError
        ]),
        el('p', {className:'fixed-cat'}, [el('i', {attrs:{style:`background:${cat.color}`, 'aria-hidden':'true'}}), `${cat.label} · fast udgift`]),
        el('p', {className:'fixed-note', textContent: expense.skipped
            ? `Sprunget over i ${mn}. Gem eller tryk på Medregn for at tælle den med igen.`
            : planned !== null ? `Gælder kun ${mn}. Budgettet siger ${DK.format(planned)} kr. pr. måned${again}.`
            : `Gælder kun ${mn}.`}),
        el('button', {className:'btn btn-secondary fixed-skip', type:'button', textContent: expense.skipped ? `Medregn i ${mn}` : `Spring over i ${mn}`, onclick: toggleSkip})
    ]);

    function save(){
        if(!commitNumberInput(amount)){ amount.focus(); return false; }   // et regnestykke, der ikke kan regnes ud
        const value = Math.round((parseFloat(amount.value) || 0) * 100) / 100;
        if(!(value > 0)){
            amountError.textContent = `Skriv beløbet for ${mn} – eller spring udgiften over.`;
            amount.setAttribute('aria-invalid', 'true');
            amount.focus();
            return false;
        }
        const list = loadExpenses();
        const index = list.findIndex(e => e.id === expense.id);
        if(index < 0) return;
        const saved = {...list[index], amount: value};
        delete saved.skipped;
        if(planned !== null && value === planned) delete saved.edited; else saved.edited = true;
        list[index] = saved;
        saveExpenses(list);
        renderSpending();
        onChange?.();
    }

    const handle = openDialog({title:`${name} · ${mn}`, content,
        actions:[{label:'Annullér', variant:'secondary'}, {label:'Gem', variant:'primary', onClick: save}]});
    handle.dialog.classList.add('expense-dialog');
    return handle;
}

/**
 * "Vælg faste udgifter": alle budgettets poster med flueben ved dem, der er faste. Første gang er
 * posterne i de kategorier, hvor regningerne plejer at være faste, valgt på forhånd. Gem gør de
 * valgte faste fra denne måned (med fortryd).
 */
function openFixedChooser(){
    const items = loadBudgetItems();
    const firstTime = !Object.values(items).flat().some(item => item.fixed);
    const choices = [];
    const total = el('div', {className:'choose-total', attrs:{'aria-live':'polite'}});
    const refresh = () => {
        const on = choices.filter(c => c.box.checked);
        total.replaceChildren(
            el('span', {textContent:`${on.length} ${on.length === 1 ? 'fast udgift' : 'faste udgifter'}`}),
            el('strong', {textContent:`${DK.format(on.reduce((sum, c) => sum + fixedMonthlyAmount(c.item), 0))} kr. pr. måned`}));
    };
    const groups = getBudgetCategories().map(cat => {
        const rows = (items[cat.id] || []).map((item, index) => ({item, index})).filter(({item}) => fixedMonthlyAmount(item) > 0);
        if(!rows.length) return null;
        return el('div', {className:'choose-group'}, [
            el('div', {className:'category-group-label', textContent: cat.label}),
            ...rows.map(({item, index}) => {
                const box = el('input', {type:'checkbox', checked: firstTime ? SUGGESTED_FIXED_CATEGORIES.includes(cat.id) : !!item.fixed, onchange: refresh});
                choices.push({catId: cat.id, index, item, box});
                const freq = parseFloat(item.freq) || 1;
                return el('label', {className:'toggle-row choose-row'}, [
                    box,
                    el('span', {className:'choose-name', textContent: (item.label || '').trim() || 'Uden navn'}),
                    el('span', {className:'choose-sum', textContent: DK.format(fixedMonthlyAmount(item)) + ' kr.'}),
                    ...(freq > 1 ? [el('small', {textContent:`${DK.format(parseFloat(item.amount) || 0)} kr. ${freqLabel(freq)}`})] : [])
                ]);
            })
        ]);
    }).filter(Boolean);

    if(!groups.length){
        openDialog({title:'Vælg faste udgifter', content:'Budgettet har ingen poster med et beløb endnu. Tilføj dem under Kategorier, så kan du vælge de faste her.',
            actions:[{label:'Færdig', variant:'primary'}]});
        return;
    }
    refresh();

    function save(){
        const before = loadBudgetItems();
        const next = loadBudgetItems();
        const month = monthOf(todayIso());
        choices.forEach(({catId, index, box}) => {
            if(next[catId]?.[index]) next[catId][index] = setItemFixed(next[catId][index], box.checked, month, newBudgetItemId);
        });
        saveBudgetItems(next);
        updateBudget();
        const count = choices.filter(c => c.box.checked).length;
        notify(count ? `${count} ${count === 1 ? 'fast udgift tæller' : 'faste udgifter tæller'} nu med hver måned.` : 'Ingen faste udgifter er valgt.',
            {actionLabel:'Fortryd', onAction: () => {
                saveBudgetItems(before);
                updateBudget();
            }});
    }

    openDialog({
        title:'Vælg faste udgifter',
        content: el('div', {}, [
            el('p', {className:'choose-intro', textContent:'Sæt flueben ved regninger, der er de samme hver måned. De tæller med som brugt den 1., så du kun skriver det, der svinger, ind.'
                + (firstTime ? ' Vi har sat flueben ved dem, der plejer at være faste.' : '')}),
            ...groups,
            total
        ]),
        actions:[{label:'Annullér', variant:'secondary'}, {label:'Gem', variant:'primary', onClick: save}]
    });
}

/**
 * "Denne måned" på Oversigt: månedens forbrug mod budgettet (de faste udgifter talt med), den
 * kategori, der er tættest på grænsen (eller dem, der er over), og en knap til en ny udgift.
 * Kortet er skjult, når der hverken er et budget eller udgifter.
 */
function renderOverviewSpend(){
    const card = document.getElementById('ovSpend');
    syncFixed();
    const m = monthSpending({categories: getBudgetCategories(), items: loadBudgetItems(), expenses: loadExpenses(), month: monthOf(todayIso())});
    card.hidden = !(m.budget > 0 || m.count > 0);
    if(card.hidden) return;

    const watch = spendWatch(m.rows);
    const label = row => el('b', {textContent: expenseCategory(row.catId).label});
    let watchLine = [];
    if(watch?.over){
        const [row] = watch.over;
        watchLine = [el('p', {className:'ov-spend-watch is-over'}, [warningIcon(), el('span', {}, watch.over.length > 1
            ? [`${watch.over.length} kategorier er over budget`]
            : row.state === 'nobudget' ? [label(row), ' har intet budget']
            : ['Over budget: ', label(row), `, ${DK.format(Math.round(row.spent) - Math.round(row.budget))} kr. over`])])];
    } else if(watch?.closest){
        const row = watch.closest;
        watchLine = [el('p', {className:'ov-spend-watch'}, [el('span', {}, ['Tættest på grænsen: ', label(row),
            row.state === 'full' ? ', hele budgettet er brugt' : `, ${DK.format(Math.round(row.budget) - Math.round(row.spent))} kr. tilbage`])])];
    }

    card.replaceChildren(
        el('div', {className:'panel-title-row'}, [
            el('h2', {className:'panel-title', id:'ovSpendTitle', textContent:'Denne måned'}),
            el('button', {className:'link-btn', type:'button', textContent:'Budget ›', attrs:{'aria-label':'Se Denne måned i Budget'}, onclick: () => {
                showSection('budget');
                document.getElementById('budgetSpendPanel').scrollIntoView({block:'start'});
            }})
        ]),
        el('p', {className:'ov-spend-total'}, [DK.format(m.spent) + ' kr.', ...(m.budget > 0 ? [' ', el('small', {textContent:`af ${DK.format(m.budget)} kr.`})] : [])]),
        spendSplit(m, true),
        ...watchLine,
        el('div', {className:'ov-spend-actions'}, [
            el('button', {className:'btn btn-secondary', type:'button', textContent:'+ Tilføj udgift', onclick: () => openExpenseDialog()})
        ])
    );
}

// Kategorierne ligger på telefoner foldet sammen, når budgettet er lagt - men et tomt budget
// skal man kunne komme i gang med, så der er de åbne, til man selv folder dem.
(function openEmptyBudgetCategories(){
    let stored = null;
    try{ stored = localStorage.getItem('collapsed:budgetCategoriesPanel'); } catch(e){ /* intet valg */ }
    const empty = !Object.values(loadBudgetItems()).some(list => list.length);
    if(stored === null && empty) togglePanel(document.querySelector('#budgetCategoriesPanel .panel-toggle'), true, false);
})();

renderSpending();
// Når appen åbnes igen (fx næste dag på telefonen), tegnes kortet forfra, så måneden passer.
document.addEventListener('visibilitychange', () => { if(!document.hidden) renderSpending(); });
