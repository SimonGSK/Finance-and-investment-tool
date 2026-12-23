/**
 * @file Udgifter i Budget: skriv dine udgifter ind (beløb, dato, kategori og en kort note), og se
 * under "Denne måned", hvor meget af hver kategoris budget der er brugt. Et tryk på en kategori
 * viser månedens udgifter i den; hver kan rettes eller slettes (med fortryd).
 *
 * Faste udgifter (husleje, abonnementer, forsikring ...) skrives ikke ind: en budgetpost, der er
 * sat til "fast", tæller med som brugt den 1. i hver måned og står i sin kategori sammen med de
 * andre udgifter. Beløbet kan rettes, og udgiften kan fjernes (✕) - kun i måneden eller fra måneden
 * og frem. Et tryk på en kategori viser også, hvad den koster i snit pr. måned.
 *
 * Udgifterne gemmes i localStorage under 'budgetExpenses' som en liste af
 * {id, date:'YYYY-MM-DD', cat, amount, note}. En fast udgift har desuden {fixed:<postens id>} og
 * evt. edited (beløbet er rettet i måneden) eller skipped (fjernet i måneden). De kommer med i
 * backupfilen og flettes på id, når en fil hentes (sync.js). Kategorierne er budgettets egne
 * (budget.js), og beregningerne ligger i calc.js (monthSpending, syncFixedExpenses, stopFixedFrom,
 * changeFixedFrom, categoryAverage, expensesInMonth, budgetUse). Hver måned måles mod det budget, der
 * gjaldt dengang (budget-months.js). Indlæses efter budget.js og budget-months.js.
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

/**
 * @returns {{id:string, label:string, color:string, deleted?:boolean, unknown?:boolean}} kategorien. En, der er
 *   slettet, har stadig sit navn fra de gemte budgetter (deleted) - ellers er den "Ukendt kategori" (unknown)
 */
function expenseCategory(catId){
    const cats = getBudgetCategories();
    return cats.find(c => c.id === catId) || deletedCategories(loadBudgetHistory(), cats).find(c => c.id === catId) || {id:catId, label:'Ukendt kategori', color:'var(--neutral-series)', unknown:true};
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
 * bjælken - og uden måned står der også "heraf 600 kr. fast" (eller "alt er fast") i teksten.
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
    if(use.fixed > 0 && !month) note.append(Math.round(use.fixed) === Math.round(use.spent) ? ' · alt er fast' : ` · heraf ${DK.format(use.fixed)} kr. fast`);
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

/** Under en tidligere måneds tal: hvilket budget den er målt mod. */
function pastBudgetNote(m, month){
    return el('p', {className:'budget-note', textContent: m.saved
        ? `Målt mod budgettet, som det var i ${monthLabel(month)}.`
        : `Budgettet for ${bareMonthName(month)} er ikke gemt. Måneden er målt mod budgettet fra ${monthLabel(m.from)}.`});
}

/**
 * Tegner "Denne måned": månedens forbrug og én række pr. kategori med udgifter - de faste med. En
 * tidligere måned måles mod det budget, der gjaldt dengang.
 */
function renderSpending(){
    const current = monthOf(todayIso());
    // Står appen åben ind i en ny måned, følger "Denne måned" med - medmindre man selv har bladret væk.
    if(current !== spendCurrent){
        if(spendMonth === spendCurrent) spendMonth = current;
        spendCurrent = current;
    }
    syncFixed();
    syncBudgetHistory();
    const expenses = loadExpenses();
    const m = spendingInMonth(spendMonth, expenses);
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
        if(m.over) sub.push(' · ', el('span', {className:'is-over', textContent:`${m.over}\u00a0${m.over === 1 ? 'kategori' : 'kategorier'}\u00a0over`}));
        summary.replaceChildren(
            el('p', {className:'spend-total', textContent: DK.format(m.spent) + ' kr.'}),
            el('p', {className:'spend-total-sub'}, sub),
            ...(m.fixed.spent > 0 ? [spendSplit(m)] : []),
            ...(spendMonth < current && m.budget > 0 ? [pastBudgetNote(m, spendMonth)] : []));
    }
    if(isCurrent && fixedTipWanted()) summary.append(fixedTip());

    document.getElementById('spendList').replaceChildren(...m.rows.map(row => {
        const cat = expenseCategory(row.catId);
        const {bar, note, isOver} = budgetUseParts(row);
        if(cat.deleted && !row.unknown) note.append(' · slettet siden');
        return el('button', {className:'spend-row' + (isOver ? ' is-over' : ''), type:'button', onclick: () => openCategoryMonthDialog(row.catId, spendMonth),
            attrs:{'aria-haspopup':'dialog'}}, [
            el('i', {className:'spend-dot', attrs:{style:`background:${cat.color}`, 'aria-hidden':'true'}}),
            el('span', {className:'spend-name', textContent: cat.label}),
            el('span', {className:'spend-of'}, spentOfText(row)),
            bar,
            note
        ]);
    }));
    renderMonths();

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
        ...(cats.some(c => c.id === initialCat) ? [] : [el('option', {value:initialCat, textContent: expenseCategory(initialCat).label, selected:true})]),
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
        const budget = budgetInMonth(loadBudgetHistory(), month).budget[category.value] || 0;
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
 * "Snit pr. måned" i en kategoris dialog: hvad kategorien har kostet i snit i de hele måneder, man
 * har skrevet udgifter ind (categoryAverage i calc.js), og kategorien måned for måned - eller at snittet
 * kommer, når måneden er omme.
 * @param {string} catId
 * @param {string} month måneden, dialogen viser
 * @param {(month:string) => void} onPick kaldes, når man trykker på en måned i grafen
 * @returns {HTMLElement}
 */
function categoryAverageBox(catId, month, onPick){
    const current = monthOf(todayIso());
    const expenses = loadExpenses();
    const avg = categoryAverage({expenses, catId, month: current});
    if(!avg) return el('p', {className:'cat-avg is-empty', textContent:`Snittet pr. måned kommer, når ${monthName(current)} er omme.`});
    const months = spendingByMonth({expenses, history: loadBudgetHistory(), month: current, catId});
    const count = avg.months.length;
    return el('div', {className:'cat-avg'}, [
        el('span', {className:'cat-avg-label', textContent:'Snit pr. måned'}),
        el('strong', {textContent: DK.format(Math.round(avg.average)) + ' kr.'}),
        monthsChart(months, month, onPick),
        monthsLegend(months, true),
        el('span', {className:'cat-avg-sub', textContent:`Snit af ${count} ${count === 1 ? 'måned' : 'måneder'}, faste udgifter med. ${capitalize(monthName(current))} kommer med, når den er omme.`})
    ]);
}

/** Den faste post bag en udgift, hvis den stadig er fast i udgiftens måned - ellers null. */
function activeFixedItem(expense){
    const found = findFixedItem(loadBudgetItems(), expense.fixed);
    return found && fixedActiveIn(found.item, monthOf(expense.date)) ? found : null;
}

/**
 * Dialogen for én kategori i en måned: brugt i forhold til budgettet, snittet pr. måned og alle
 * udgifterne, nyeste først - de faste med et "Fast"-mærke. Et tryk på en måned i grafen skifter
 * dialogen til den. Et tryk på en udgift retter den; ✕
 * sletter den (med fortryd) - en fast spørger først, om den kun skal væk i måneden eller fra nu af.
 * En fast udgift, der kun er fjernet i måneden, kan medregnes igen nederst.
 * @param {string} catId
 * @param {string} month 'YYYY-MM'
 */
function openCategoryMonthDialog(catId, month){
    const cat = expenseCategory(catId);
    const body = el('div', {className:'cat-month'});
    const title = () => `${cat.label} · ${monthName(month)}`;

    /** Et tryk på en måned i grafen: samme dialog, men for den måned. */
    function pickMonth(next){
        month = next;
        render();
        handle.dialog.querySelector('.dialog-title').textContent = title();
        body.querySelector('.months-col[aria-pressed=true]')?.focus();
    }

    function render(){
        const mn = monthName(month);
        // I denne måned skal udgifter i en slettet kategori flyttes; i de gamle måneder står de, som de var.
        const gone = cat.unknown || (!!cat.deleted && month >= monthOf(todayIso()));
        const all = expensesInMonth(loadExpenses(), month, catId);
        const list = all.filter(e => !e.skipped);
        const removed = all.filter(e => e.skipped && e.fixed && activeFixedItem(e));
        const sum = rows => rows.reduce((total, e) => total + (parseFloat(e.amount) || 0), 0);
        const use = {...budgetUse(sum(list), gone ? 0 : budgetInMonth(loadBudgetHistory(), month).budget[catId] || 0), fixed: sum(list.filter(e => e.fixed))};
        const {bar, note, isOver} = budgetUseParts(use, month, gone);
        body.classList.toggle('is-over', isOver);
        body.replaceChildren(
            el('div', {className:'cat-month-head'}, [
                el('strong', {textContent: DK.format(use.spent) + ' kr.'}),
                use.budget > 0 ? el('span', {textContent:`af ${DK.format(use.budget)} kr.`}) : ''
            ]),
            bar, note,
            categoryAverageBox(catId, month, pickMonth),
            list.length
                ? el('ul', {className:'expense-list'}, list.map(e => {
                    const name = e.note || (e.fixed ? 'Uden navn' : 'Uden note');
                    return el('li', {className:'expense-item'}, [
                        el('button', {className:'expense-edit', type:'button', attrs: e.fixed
                            ? {'aria-haspopup':'dialog', 'aria-label':`Ret fast udgift: ${name}, ${expenseKr(e.amount)} kr.`}
                            : {'aria-label':`Ret udgift: ${formatDanishDate(e.date)}, ${name}, ${expenseKr(e.amount)} kr.`},
                            onclick: () => e.fixed ? openFixedExpenseDialog(e, render) : openExpenseDialog({expense:e, onChange: render})}, [
                            el('span', {className:'expense-date', textContent: expenseDay(e.date)}),
                            e.fixed
                                ? el('span', {className:'expense-text'}, [el('span', {className:'expense-text-name', textContent: name}), fixedTag()])
                                : el('span', {className:'expense-text' + (e.note ? '' : ' is-empty'), textContent: name}),
                            el('span', {className:'expense-sum', textContent: expenseKr(e.amount) + ' kr.'})
                        ]),
                        el('button', {className:'icon-remove', type:'button', textContent:'✕',
                            attrs:{'aria-label': e.fixed ? `Fjern fast udgift: ${name}` : `Slet udgift: ${formatDanishDate(e.date)}, ${name}`},
                            onclick: () => e.fixed ? removeFixedExpense(e, render) : deleteExpense(e.id, render)})
                    ]);
                }))
                : el('p', {className:'empty-note expense-none', textContent:`Ingen udgifter i ${monthLabel(month)}.`}),
            ...removed.map(e => el('p', {className:'expense-removed'}, [
                `Fjernet i ${mn}: `, el('b', {textContent: e.note || 'Uden navn'}),
                el('button', {className:'link-btn', type:'button', textContent:'Medregn igen', attrs:{'aria-label':`Medregn ${e.note || 'den faste udgift'} i ${mn} igen`},
                    onclick: () => { setFixedSkipped(e.id, false); render(); }})
            ])),
            cat.unknown || cat.deleted ? '' : el('button', {className:'btn btn-secondary', type:'button', textContent:'+ Tilføj udgift',
                onclick: () => openExpenseDialog({catId, date: defaultDateIn(month), onChange: render})})
        );
    }

    render();
    const handle = openDialog({
        title: title(),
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
 * Fjerner en fast udgift i dens måned - eller medregner den igen. Den fjernede bliver liggende med
 * skipped, så den ikke kommer igen af sig selv eller fra en backupfil.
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

/** "januar" efter december - månedens navn uden årstal. */
function bareMonthName(month){
    return monthLabel(month).split(' ')[0];
}

/**
 * Gemmer en ændring af en fast post og dens udgifter (fra stopFixedFrom eller changeFixedFrom i
 * calc.js) og giver en funktion, der fortryder den: posten og de udgifter, der blev ændret, får
 * deres gamle udgave igen - resten af budgettet røres ikke. Får posten et nyt beløb fra en tidligere
 * måned og frem, følger de gemte budgetter derfra med.
 * @param {{items:object, expenses:object[]}} result
 * @param {string} itemId
 * @param {string} [changedFrom] måneden, det nye beløb gælder fra, 'YYYY-MM' (kun når beløbet er rettet)
 * @returns {() => void} fortryd
 */
function saveFixedChange(result, itemId, changedFrom){
    const beforeItem = findItemById(loadBudgetItems(), itemId);
    const beforeList = loadExpenses();
    const beforeHistory = loadBudgetHistory();
    const afterItem = findItemById(result.items, itemId);
    if(changedFrom && beforeItem && afterItem) saveBudgetHistory(changeBudgetFrom({
        history: beforeHistory, expenses: beforeList, itemId, catId: afterItem.catId, month: changedFrom,
        from: fixedMonthlyAmount(beforeItem.item), to: fixedMonthlyAmount(afterItem.item), now: Date.now()
    }));
    const changed = beforeList.filter((e, i) => JSON.stringify(e) !== JSON.stringify(result.expenses[i]));
    saveBudgetItems(result.items);
    saveExpenses(result.expenses);
    updateBudget();
    return () => {
        if(beforeItem){
            const items = loadBudgetItems();
            const list = items[beforeItem.catId] || [];
            const index = list.findIndex(i => i && i.id === itemId);
            if(index >= 0) list[index] = beforeItem.item; else (items[beforeItem.catId] = list).push(beforeItem.item);
            saveBudgetItems(items);
        }
        const old = new Map(changed.map(e => [e.id, e]));
        saveExpenses(loadExpenses().map(e => old.get(e?.id) || e));
        if(changedFrom) saveBudgetHistory(beforeHistory);
        updateBudget();
    };
}

/** Budgetposten med et id, uanset om den er fast. @returns {{item:object, catId:string}|null} */
function findItemById(items, itemId){
    for(const [catId, list] of Object.entries(items || {})){
        const item = (Array.isArray(list) ? list : []).find(i => i && i.id === itemId);
        if(item) return {item: {...item}, catId};
    }
    return null;
}

/**
 * ✕ på en fast udgift: skal den kun væk i dens måned, eller i den og alle kommende måneder? "Kun
 * denne måned" fjerner udgiften i måneden; posten i budgettet er uændret. "Denne og alle kommende"
 * stopper posten som fast fra måneden (tidligere måneder står, som de var), men den bliver i
 * budgettet. Begge med fortryd. En udgift, hvis post ikke længere er fast, fjernes bare i måneden.
 * @param {{id:string, date:string, cat:string, amount:number, note?:string, fixed:string}} expense
 * @param {() => void} [onChange] kaldes efter ændringen og efter en fortrydelse
 */
function removeFixedExpense(expense, onChange){
    const month = monthOf(expense.date);
    const mn = monthName(month);
    const name = expense.note || 'Den faste udgift';
    const onlyThisMonth = () => {
        setFixedSkipped(expense.id, true);
        onChange?.();
        notify(`${name} er fjernet i ${mn}.`, {actionLabel:'Fortryd', onAction: () => {
            setFixedSkipped(expense.id, false);
            onChange?.();
        }});
    };
    const found = activeFixedItem(expense);
    if(!found){ onlyThisMonth(); return; }

    const isCurrent = month === monthOf(todayIso());
    const choice = (title, sub, value) => el('button', {className:'scope-choice', type:'button', onclick: () => handle.close(value)}, [
        el('strong', {textContent: title}), el('span', {textContent: sub})]);
    const handle = openDialog({
        title: `Fjern ${expense.note || 'den faste udgift'}?`,
        content: el('div', {}, [
            el('p', {className:'dialog-text', textContent:`${name} er en fast udgift på ${expenseKr(fixedMonthlyAmount(found.item))} kr. pr. måned i ${expenseCategory(expense.cat).label}.`}),
            el('div', {className:'scope-choices'}, [
                choice(isCurrent ? 'Kun denne måned' : `Kun ${mn}`, `${name} tæller med igen fra ${bareMonthName(shiftMonth(month, 1))}. Budgettet er uændret.`, 'month'),
                choice(isCurrent ? 'Denne og alle kommende måneder' : `${capitalize(mn)} og alle kommende måneder`,
                    `${name} tæller ikke længere med af sig selv. ${capitalize(bareMonthName(shiftMonth(month, -1)))} og før er uændret, og posten bliver i budgettet.`, 'on')
            ])
        ]),
        actions: [{label:'Annullér', variant:'secondary'}]
    });
    handle.result.then(value => {
        if(value === 'month') onlyThisMonth();
        if(value !== 'on') return;
        const result = stopFixedFrom({items: loadBudgetItems(), expenses: loadExpenses(), itemId: expense.fixed, month});
        if(!result) return;
        const undo = saveFixedChange(result, expense.fixed);
        onChange?.();
        notify(`${name} er fjernet fra ${mn} og frem.`, {actionLabel:'Fortryd', onAction: () => { undo(); onChange?.(); }});
    });
}

/**
 * Retter en fast udgift: et andet beløb kun i dens måned (fx en højere elregning) - eller i den og
 * alle kommende måneder, så posten i budgettet får det nye beløb. Gemmes budgettets eget beløb for
 * måneden, følger udgiften budgettet igen. "Fjern" stiller samme spørgsmål som ✕.
 * @param {{id:string, date:string, cat:string, amount:number, note?:string, fixed:string, edited?:boolean, skipped?:boolean}} expense
 * @param {() => void} [onChange] kaldes, når udgiften er ændret
 */
function openFixedExpenseDialog(expense, onChange){
    const month = monthOf(expense.date);
    const mn = monthName(month);
    const isCurrent = month === monthOf(todayIso());
    const found = activeFixedItem(expense);
    const planned = found ? fixedMonthlyAmount(found.item) : null;
    const cat = expenseCategory(expense.cat);
    const name = expense.note || 'Fast udgift';

    const amount = el('input', {type:'number', className:'number-input expense-amount-input', id:'fixedAmount', min:0, step:1, placeholder:'0',
        value: String(expense.amount), attrs:{'data-amount':'', 'aria-describedby':'fixedAmountError'}});
    const amountError = el('div', {className:'field-error', id:'fixedAmountError', attrs:{role:'alert'}});
    let typed = Number(expense.amount) || 0;   // beløbet, også mens der står et regnestykke
    const fromNowSub = el('span');
    const refresh = () => {
        const freq = found ? parseFloat(found.item.freq) || 1 : 1;
        fromNowSub.textContent = freq > 1
            ? `Posten i budgettet rettes til ${expenseKr(Math.round(typed * freq * 100) / 100)} kr. ${freqLabel(freq)} (${expenseKr(typed)} kr. pr. måned).`
            : `Posten i budgettet rettes til ${expenseKr(typed)} kr. pr. måned.`;
    };
    const changed = () => { amountError.textContent = ''; amount.removeAttribute('aria-invalid'); refresh(); };
    amount.addEventListener('input', () => { typed = parseFloat(amount.value) || 0; changed(); });
    amount.addEventListener('calcpreview', e => { typed = e.detail.value; changed(); });
    refresh();

    const option = (value, title, sub, checked) => el('label', {className:'scope-option'}, [
        el('input', {type:'radio', name:'fixedScope', value, checked}),
        el('strong', {textContent: title}),
        typeof sub === 'string' ? el('span', {textContent: sub}) : sub
    ]);
    const scope = found ? el('fieldset', {className:'scope-field'}, [
        el('legend', {textContent:'Gælder'}),
        option('month', isCurrent ? 'Kun denne måned' : `Kun ${mn}`,
            `Budgettet siger ${expenseKr(planned)} kr. Fra ${bareMonthName(shiftMonth(month, 1))} tæller ${expenseKr(planned)} kr. igen.`, true),
        option('on', isCurrent ? 'Denne og alle kommende måneder' : `${capitalize(mn)} og alle kommende måneder`, fromNowSub, false)
    ]) : el('p', {className:'fixed-note', textContent:`Gælder kun ${mn}.`});

    const content = el('div', {}, [
        el('div', {className:'expense-amount'}, [
            el('label', {htmlFor:'fixedAmount', textContent:`Beløb i ${mn}`}),
            el('div', {className:'expense-amount-row'}, [amount, el('span', {className:'expense-amount-unit', textContent:'kr.', attrs:{'aria-hidden':'true'}})]),
            amountError
        ]),
        el('p', {className:'fixed-cat'}, [el('i', {attrs:{style:`background:${cat.color}`, 'aria-hidden':'true'}}), `${cat.label} · fast udgift`]),
        scope,
        el('button', {className:'btn btn-secondary fixed-remove', type:'button', textContent:`Fjern ${expense.note || 'udgiften'} …`,
            onclick: () => { handle.close(); removeFixedExpense(expense, onChange); }})
    ]);

    function save(){
        if(!commitNumberInput(amount)){ amount.focus(); return false; }   // et regnestykke, der ikke kan regnes ud
        const value = Math.round((parseFloat(amount.value) || 0) * 100) / 100;
        if(!(value > 0)){
            amountError.textContent = `Skriv beløbet for ${mn} – eller fjern udgiften.`;
            amount.setAttribute('aria-invalid', 'true');
            amount.focus();
            return false;
        }
        if(found && content.querySelector('input[name="fixedScope"]:checked')?.value === 'on'){
            const result = changeFixedFrom({items: loadBudgetItems(), expenses: loadExpenses(), itemId: expense.fixed, month, amount: value});
            if(!result) return;
            const undo = saveFixedChange(result, expense.fixed, month);
            onChange?.();
            notify(`${name} er rettet til ${expenseKr(value)} kr. pr. måned fra ${mn}.`, {actionLabel:'Fortryd', onAction: () => { undo(); onChange?.(); }});
            return;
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
                const box = el('input', {type:'checkbox', checked: firstTime ? SUGGESTED_FIXED_CATEGORIES.includes(cat.id) : fixedNow(item, monthOf(todayIso())), onchange: refresh});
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
        watchLine = [el('p', {className:'ov-spend-watch is-closest'}, [el('span', {}, ['Tættest på grænsen: ', label(row),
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
