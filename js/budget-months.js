/**
 * @file Budgettet måned for måned: husker, hvad budgettet var i hver måned, så tidligere måneder måles
 * mod det, der gjaldt dengang - og viser forbruget over tid under "Måned for måned" i Budget og i en
 * kategoris dialog.
 *
 * Budgettets ændringer gemmes i localStorage under 'budgetHistory' som en liste af
 * {date:'YYYY-MM-01', budget:{<kategori-id>: kr. pr. måned}, cats:{<egne kategoriers navne>}, at:<ms>}:
 * budgettet fra den måned og frem til den næste ændring. Beregningerne ligger i calc.js (recordBudget,
 * budgetInMonth, spendingByMonth, monthsSummary). Listen er med i backupfilen, og ved en fletning gælder
 * den seneste ændring for hver måned (sync.js).
 *
 * Graferne er almindelige knapper med søjler, ikke Chart.js, så de kan trykkes på med en finger og læses
 * op. Beløbene står kun som tekst ved siden af, så "Skjul beløb" (hide-amounts.js) skjuler dem som resten.
 * Indlæses efter budget.js og før expenses.js, som tegner det hele.
 */

const BUDGET_HISTORY_KEY = 'budgetHistory';

/** Måneden, der er trykket på i "Måned for måned" (null: den seneste hele måned). */
let monthsPicked = null;

/** @returns {{date:string, budget:Object<string, number>, cats?:object, at:number}[]} */
function loadBudgetHistory(){
    try{
        const list = JSON.parse(localStorage.getItem(BUDGET_HISTORY_KEY) || '[]');
        return Array.isArray(list) ? list.filter(h => h && /^\d{4}-\d{2}-01$/.test(h.date) && h.budget && typeof h.budget === 'object') : [];
    } catch(e){ return []; }
}

/** @param {{date:string, budget:Object<string, number>, cats?:object, at:number}[]} history */
function saveBudgetHistory(history){
    localStorage.setItem(BUDGET_HISTORY_KEY, JSON.stringify(history));
}

/** Husker budgettet, hvis det er ændret (recordBudget i calc.js). Gemmer kun, når der er noget nyt. */
function syncBudgetHistory(){
    const changedAt = readSyncTimes().budgetItems || 0;
    const next = recordBudget({
        history: loadBudgetHistory(),
        snapshot: budgetSnapshot(getBudgetCategories(), loadBudgetItems()),
        month: monthOf(todayIso()), now: Date.now(),
        changedAt, since: changedAt ? monthOf(todayIso(new Date(changedAt))) : undefined
    });
    if(next) saveBudgetHistory(next);
}

/**
 * Forbruget i en måned mod månedens eget budget. I tidligere måneder er de kategorier med, der er slettet siden.
 * @param {string} month 'YYYY-MM'
 * @param {object[]} expenses
 * @returns {ReturnType<typeof monthSpending> & {saved:boolean, from:string|null}}
 */
function spendingInMonth(month, expenses){
    const history = loadBudgetHistory();
    const now = getBudgetCategories();
    const {budget, saved, from} = budgetInMonth(history, month);
    const categories = month < monthOf(todayIso()) ? now.concat(deletedCategories(history, now)) : now;
    return {...monthSpending({categories, items: loadBudgetItems(), expenses, month, budget}), saved, from};
}

/** '2026-12' -> 'dec' */
function shortMonth(month){
    return new Date(month + '-01T00:00:00').toLocaleDateString('da-DK', {month:'short'}).replace('.', '').slice(0, 3);
}

/** En måneds tal i ord: "af 20.008 kr. · 490 kr. under". */
function monthBudgetText(m){
    if(!(m.budget > 0)) return 'intet budget';
    const left = Math.round(m.budget) - Math.round(m.spent);
    return `af ${DK.format(m.budget)} kr. · ` + (left === 0 ? 'hele budgettet er brugt'
        : `${DK.format(Math.abs(left))} kr. ${left < 0 ? 'over' : m.current ? 'tilbage' : 'under'}`);
}

/**
 * Søjlerne: én knap pr. måned med det brugte (faste nederst, skrevet ind øverst) og en streg ved månedens
 * eget budget. Over budget er den øverste del rød; den måned, der er i gang, er skraveret, og stregen er
 * stiplet, hvor budgettet ikke er månedens eget.
 * @param {ReturnType<typeof spendingByMonth>} months
 * @param {string} picked den valgte måned, 'YYYY-MM'
 * @param {(month:string) => void} onPick
 * @returns {HTMLElement}
 */
function monthsChart(months, picked, onPick){
    const top = Math.max(1, ...months.map(m => Math.max(m.spent, m.budget))) * 1.04;
    const pct = v => (v / top * 100).toFixed(1) + '%';
    const bar = (value, cls) => el('i', {className: cls, attrs:{style:`height:${pct(value)}`}});
    return el('div', {className:'months-chart', attrs:{role:'group', 'aria-label':'Forbrug måned for måned'}}, months.map((m, i) => {
        const typed = m.spent - m.fixed;
        const state = m.current ? ' is-current' : m.state === 'over' ? ' is-over' : '';
        return el('button', {className:'months-col' + state, type:'button', onclick: () => onPick(m.month), attrs:{
            'aria-pressed': String(m.month === picked),
            'aria-label': `${capitalize(monthLabel(m.month))}${m.current ? ' (i gang)' : ''}: ${DK.format(m.spent)} kr. ${monthBudgetText(m)}`
        }}, [
            el('span', {className:'months-plot', attrs:{'aria-hidden':'true'}}, [
                ...(typed > 0 ? [bar(typed, '')] : []),
                ...(m.fixed > 0 ? [bar(m.fixed, 'is-fixed')] : []),
                ...(m.budget > 0 ? [el('span', {className:'months-budget' + (m.saved ? '' : ' is-guess'), attrs:{style:`bottom:${pct(m.budget)}`}})] : [])
            ]),
            el('span', {className:'months-label', attrs:{'aria-hidden':'true'}}, [
                el('b', {textContent: shortMonth(m.month)}),
                el('span', {className:'months-year', textContent: i === 0 || m.month.endsWith('-01') ? m.month.slice(0, 4) : ''})
            ])
        ]);
    }));
}

/**
 * Forklaringen under søjlerne. I en kategoris dialog er den kort: bjælken øverst viser allerede farverne.
 * @param {ReturnType<typeof spendingByMonth>} months
 * @param {boolean} [short]
 */
function monthsLegend(months, short = false){
    const key = (cls, label) => el('span', {className: cls}, [el('i', {attrs:{'aria-hidden':'true'}}), label]);
    const current = months.find(m => m.current);
    const budget = months.some(m => m.budget > 0);
    return el('div', {className:'months-legend'}, [
        ...(!short && months.some(m => m.fixed > 0) ? [key('is-fixed', 'Faste')] : []),
        ...(short ? [] : [key('', 'Skrevet ind')]),
        ...(!short && months.some(m => !m.current && m.state === 'over') ? [key('is-over', 'Over budget')] : []),
        ...(budget ? [key('is-budget', 'Budget')] : []),
        ...(short && months.some(m => m.budget > 0 && !m.saved) ? [key('is-guess', 'ikke gemt')] : []),
        ...(current ? [key('is-current', short ? 'i gang' : `${capitalize(bareMonthName(current.month))} er i gang`)] : [])
    ]);
}

/** Vælgeren over grafen: alle kategorier, eller en af dem, der er udgifter i. Valget beholdes, når den tegnes igen. */
function renderMonthsCategories(expenses, from){
    const select = document.getElementById('monthsCategory');
    const used = new Set(expenses.filter(e => !e.skipped && monthOf(e.date) >= from).map(e => e.cat));
    const now = getBudgetCategories();
    const options = [{id:'', label:'Alle kategorier'}, ...now.concat(deletedCategories(loadBudgetHistory(), now)).filter(c => used.has(c.id))];
    const picked = options.some(c => c.id === select.value) ? select.value : '';
    select.replaceChildren(...options.map(c => el('option', {value: c.id, textContent: c.label + (c.deleted ? ' (slettet)' : ''), selected: c.id === picked})));
    return picked;
}

/**
 * "Måned for måned": snittet, søjlerne og tallene for den måned, man trykker på. Skjult, indtil man har
 * skrevet den første udgift ind; grafen kommer, når den første måned er omme.
 */
function renderMonths(){
    const panel = document.getElementById('budgetMonthsPanel');
    const body = document.getElementById('monthsBody');
    const range = document.getElementById('monthsRange');
    const select = document.getElementById('monthsCategory');
    const expenses = loadExpenses();
    const history = loadBudgetHistory();
    const current = monthOf(todayIso());
    const all = spendingByMonth({expenses, history, month: current});
    panel.hidden = !all.length;
    if(panel.hidden) return;

    const ready = !!monthsSummary(all);
    select.hidden = !ready;
    range.textContent = ready ? `${capitalize(monthLabel(all[0].month))} – ${monthLabel(current)}` : '';
    if(!ready){
        body.replaceChildren(el('p', {className:'spend-empty', textContent:`Grafen kommer, når ${bareMonthName(current)} er omme. Så kan du se, hvad du bruger måned for måned, og holde det op mod budgettet.`}));
        return;
    }

    const catId = renderMonthsCategories(expenses, all[0].month);
    const months = catId ? spendingByMonth({expenses, history, month: current, catId}) : all;
    const summary = monthsSummary(months);
    const picked = months.find(m => m.month === monthsPicked) || months.filter(m => !m.current).at(-1);
    const isOver = picked.state === 'over';
    const notes = [];
    // Er budgettet ikke gemt i alle månederne, er den første en af dem, og den måles mod det ældste gemte.
    const oldest = budgetInMonth(history, all[0].month).from;
    if(months.some(m => m.budget > 0 && !m.saved)) notes.push(`Budgettet før ${monthLabel(oldest)} er ikke gemt (stiplet). De måneder er målt mod budgettet fra ${bareMonthName(oldest)}.`);
    if(summary.skipped) notes.push('Måneder, hvor du ikke har skrevet udgifter ind, tæller ikke med i snittet.');

    const hadFocus = body.contains(document.activeElement) && document.activeElement.classList.contains('months-col');
    body.replaceChildren(
        el('p', {className:'months-total', textContent: DK.format(summary.average) + ' kr.'}),
        el('p', {className:'months-sub', textContent:'i snit pr. måned'
            + (summary.budgeted ? ` · over budget i ${summary.over} af ${summary.budgeted} ${summary.budgeted === 1 ? 'måned' : 'måneder'}` : '')}),
        monthsChart(months, picked.month, month => { monthsPicked = month; renderMonths(); }),
        monthsLegend(months),
        el('div', {className:'months-pick' + (isOver ? ' is-over' : '')}, [
            el('span', {className:'months-pick-name', textContent: capitalize(monthLabel(picked.month)) + (picked.current ? ' · i gang' : '')}),
            el('strong', {textContent: DK.format(picked.spent) + ' kr.'}),
            el('span', {className:'months-pick-sub'}, [...(isOver ? [warningIcon()] : []), el('span', {textContent: monthBudgetText(picked)})]),
            el('button', {className:'link-btn', type:'button', textContent:`Se ${bareMonthName(picked.month)} ›`, onclick: () => {
                showSpendMonth(picked.month);
                document.getElementById('budgetSpendPanel').scrollIntoView({block:'start'});
            }})
        ]),
        ...notes.map(text => el('p', {className:'budget-note', textContent: text})));
    if(hadFocus) body.querySelector('.months-col[aria-pressed=true]').focus();
}
