/**
 * @file Udgifter i Budget: skriv dine udgifter ind (beløb, dato, kategori og en kort note), og se
 * under "Denne måned", hvor meget af hver kategoris budget der er brugt. Et tryk på en kategori
 * viser månedens udgifter i den; hver kan rettes eller slettes (med fortryd).
 *
 * Udgifterne gemmes i localStorage under 'budgetExpenses' som en liste af
 * {id, date:'YYYY-MM-DD', cat, amount, note}. De kommer med i backupfilen og flettes på id, når
 * en fil hentes (sync.js). Kategorierne er budgettets egne (budget.js), og beregningerne ligger i
 * calc.js (monthSpending, expensesInMonth, budgetUse). Indlæses efter budget.js.
 */

const EXPENSES_KEY = 'budgetExpenses';
// Den kategori, der sidst blev brugt, er valgt i næste udgift. Kun en bekvemmelighed på enheden.
const LAST_EXPENSE_CAT_KEY = 'budgetLastExpenseCat';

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

/**
 * Bjælken og teksten under den for én kategori i en måned: "680 kr. tilbage · 82 %",
 * "340 kr. over budget" eller "Intet budget i kategorien". Over budget har et ikon og en tekst,
 * ikke kun en farve.
 * @param {ReturnType<typeof budgetUse>} use
 * @param {string} [month] med måneden i teksten ("680 kr. tilbage i december")
 * @returns {{bar:HTMLElement, note:HTMLElement, isOver:boolean}}
 */
function budgetUseParts(use, month, unknown = use.unknown){
    const isOver = use.state === 'over' || use.state === 'nobudget';
    const width = use.share === null ? (use.spent > 0 ? 100 : 0) : Math.min(100, use.share * 100);
    const bar = el('div', {className:'spend-bar', attrs:{'aria-hidden':'true'}},
        [el('div', {className:'spend-fill', attrs:{style:`width:${width.toFixed(1)}%`}})]);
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
    return {bar, note, isOver};
}

/** "3.120 af 3.800 kr." - eller kun "450 kr." uden budget. */
function spentOfText(use){
    return use.budget > 0
        ? [el('strong', {textContent: DK.format(use.spent)}), ` af ${DK.format(use.budget)} kr.`]
        : [el('strong', {textContent: DK.format(use.spent) + ' kr.'})];
}

/** Tegner "Denne måned": månedens forbrug, og én række pr. kategori med udgifter. */
function renderSpending(){
    const current = monthOf(todayIso());
    // Står appen åben ind i en ny måned, følger "Denne måned" med - medmindre man selv har bladret væk.
    if(current !== spendCurrent){
        if(spendMonth === spendCurrent) spendMonth = current;
        spendCurrent = current;
    }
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
        if(m.over) sub.push(' · ', el('span', {className:'is-over', textContent:`${m.over} ${m.over === 1 ? 'kategori' : 'kategorier'} over`}));
        summary.replaceChildren(
            el('p', {className:'spend-total', textContent: DK.format(m.spent) + ' kr.'}),
            el('p', {className:'spend-total-sub'}, sub));
    }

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
        const use = budgetUse(list.reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0), cat.unknown ? 0 : categoryTotal(loadBudgetItems(), catId));
        const {bar, note, isOver} = budgetUseParts(use, month, cat.unknown);
        body.classList.toggle('is-over', isOver);
        body.replaceChildren(
            el('div', {className:'cat-month-head'}, [
                el('strong', {textContent: DK.format(use.spent) + ' kr.'}),
                use.budget > 0 ? el('span', {textContent:`af ${DK.format(use.budget)} kr.`}) : ''
            ]),
            bar, note,
            list.length
                ? el('ul', {className:'expense-list'}, list.map(e => el('li', {className:'expense-item'}, [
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
