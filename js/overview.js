/**
 * @file Oversigt: startsiden med nøgletal for formue, portefølje, budget og
 * nødopsparing, månedens forbrug, formuen over tid, mål, fordeling, næste skridt og genveje til
 * værktøjerne. Alt læses fra de andre dele (intet gemmes her) og tegnes, når
 * siden vises. Beregningerne ligger i calc.js og de enkelte værktøjers filer.
 */

let overviewChart = null;

/** "#0B6B4F" + 0.4 -> "rgba(11,107,79,0.4)" */
function hexToRgba(hex, alpha){
    const h = hex.trim().replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

const shortDate = iso => new Date(iso + 'T00:00:00').toLocaleDateString('da-DK', {day:'numeric', month:'short'});

let overviewRange = 0;       // antal år bagud fra seneste datapunkt; 0 = alt

/** Vælger periode i grafen (antal år, 0 = alt). */
function setOverviewRange(years){
    overviewRange = years;
    renderOverviewChart(readNetWorthHistory());
}

/**
 * Fylder periodevælgeren: "Alt" og de perioder, som dataene rækker til
 * (1, 3, 5, 10 år ...). En periode, der er lige så lang som dataene, er det samme som "Alt".
 * @returns {number} den valgte periode i år (0 = alt)
 */
function syncPeriodSelect(history){
    const select = document.getElementById('ovPeriod');
    const choices = history.length > 1 ? periodChoices(history[0].date, history.at(-1).date) : [];
    const chosen = choices.includes(overviewRange) ? overviewRange : 0;
    select.replaceChildren(...[0, ...choices].map(y => el('option', {value: String(y), textContent: y === 0 ? 'Alt' : y === 1 ? '1 år' : `${y} år`, selected: y === chosen})));
    select.closest('.period-select').hidden = !choices.length;
    return chosen;
}

/** Tegner hele oversigten. Kaldes, hver gang siden vises. */
function renderOverview(){
    const figures = currentNetWorthFigures();
    const nwHistory = readNetWorthHistory().slice().sort((a, b) => a.date.localeCompare(b.date));
    const ptHistory = readPortfolioHistory().slice().sort((a, b) => a.date.localeCompare(b.date));
    const {sum: budgetSum, groupSums} = budgetSummary(getBudgetCategories(), loadBudgetItems());
    const budgetTotal = parseFloat(document.getElementById('budgetTotalInput').value) || 0;
    const expenses = budgetSum - groupSums.opsparing;
    const hasNetWorth = figures.assets > 0 || figures.debt > 0 || nwHistory.length > 0;
    const months = emergencyFundMonths(figures.netCatKontanter, expenses);
    const year = new Date().getFullYear();

    // ---- Nøgletal: de fire kort, man har valgt (overview-cards.js) ----
    renderOverviewCards({figures, nwHistory, ptHistory, hasNetWorth, year, budgetSum, budgetTotal,
        savings: groupSums.opsparing, bufferMonths: months, ptTotals: portfolioTotals(ptHistory, year)});

    const latest = [nwHistory.at(-1)?.date, ptHistory.at(-1)?.date].filter(Boolean).sort().at(-1);
    document.getElementById('pageSub').textContent = latest ? `Seneste månedsstatus ${formatDanishDate(latest)} · alle beløb i DKK` : 'Alle beløb i DKK';

    renderOverviewYearReview(nwHistory, ptHistory);
    renderOverviewChart(nwHistory);
    renderOverviewGoals();
    renderOverviewSplit(figures);
    // Denne måned (expenses.js indlæses efter denne fil, men siden tegnes først, når alt er indlæst).
    if(typeof renderOverviewSpend === 'function') renderOverviewSpend();
    renderOverviewNext({hasNetWorth, budgetSum, months, figures, hasPortfolio: ptHistory.length > 0});
}

/** Nettoformuen på det farvede hovedkort: det seneste tal og hvide søjler, der bliver stærkere mod i dag. */
function renderOverviewChart(history){
    const years = syncPeriodSelect(history);
    const from = years ? addMonthsIso(history.at(-1).date, -12 * years) : '';
    const points = years ? history.filter(h => h.date >= from) : history.slice();
    document.getElementById('ovChartEmpty').style.display = points.length ? 'none' : 'flex';
    // Korte etiketter ("okt."); året står kun ved første søjle og ved januar.
    const labels = points.map((h, i) => {
        const d = new Date(h.date + 'T00:00:00');
        const month = d.toLocaleDateString('da-DK', {month:'short'});
        return i === 0 || d.getMonth() === 0 ? `${month} ${String(d.getFullYear()).slice(2)}` : month;
    });
    const colors = points.map((_, i) => hexToRgba('#FFFFFF', points.length === 1 ? 1 : 0.3 + 0.7 * i / (points.length - 1)));
    // Det seneste tal står stort øverst på kortet, uanset hvilken periode grafen viser.
    const heroEl = document.getElementById('ovHeroValue');
    heroEl.hidden = !history.length;
    if(history.length) heroEl.replaceChildren(DK.format(history.at(-1).value), el('span', {className:'ov-hero-unit', textContent:'kr.'}));
    document.getElementById('ovChartSub').textContent = !points.length ? 'Dine seneste månedsstatusser'
        : years === 1 ? 'Det seneste år' : years ? `De seneste ${years} år` : `Alle dine månedsstatusser siden ${formatMonthYear(points[0].date)}`;

    // Ændringen i den viste periode: fra første til sidste søjle, grøn ved stigning og rød ved fald.
    const changeEl = document.getElementById('ovChartChange');
    changeEl.hidden = points.length < 2;
    if(points.length >= 2){
        const change = points.at(-1).value - points[0].value;
        const pct = points[0].value !== 0 ? change / Math.abs(points[0].value) : null;
        changeEl.textContent = `${formatSignedKr(change)}${pct !== null ? ` (${formatSignedPct(pct)})` : ''}`;
        changeEl.classList.toggle('is-up', change > 0);
        changeEl.classList.toggle('is-down', change < 0);
    }

    const data = {labels, datasets:[{label:'Nettoformue', data: points.map(h => h.value), backgroundColor: colors, borderRadius:8, borderSkipped:false, maxBarThickness:52}]};
    // En valgt søjle, der ikke længere vises (fx efter et skift af periode), vælges fra.
    if(ovSelectedDate && !points.some(h => h.date === ovSelectedDate)) ovSelectedDate = null;
    if(overviewChart){
        overviewChart.data = data;
        overviewChart.$points = points;
        paintOverviewSelection();
        return;
    }
    const options = lineChartOptions(c => `Nettoformue: ${DK.format(c.raw)} kr.`);
    options.plugins.tooltip.callbacks.title = items => formatDanishDate(overviewChart.$points?.[items[0].dataIndex]?.date || '');
    // Rolig graf som i skitsen: ingen akser eller gitterlinjer - tallet ses, når man peger.
    options.scales.x.grid = {display:false};
    options.scales.x.border = {display:false};
    // Grafen står på det farvede kort i begge temaer: hvid tekst (theme.js springer den over).
    options.scales.x.ticks = {color:'rgba(255,255,255,0.72)', font:{family:getCSSVar('--font-sans'), size:13}, maxRotation:0, autoSkip:true};
    options.plugins.tooltip.backgroundColor = '#FFFFFF';
    options.plugins.tooltip.titleColor = options.plugins.tooltip.bodyColor = '#0E1022';
    // Søjler skal starte ved 0 - ellers ser stigningerne større ud, end de er.
    options.scales.y = {display:false, beginAtZero:true};
    // Et klik/tryk på en søjle (den nærmeste) vælger den og viser "Se måneden" under grafen; et klik
    // mere på samme søjle åbner måneden. Så åbner et tryk for at se tallet på en telefon ikke noget.
    options.onClick = (event, elements) => {
        const date = elements.length ? overviewChart.$points[elements[0].index]?.date : null;
        if(date && date === ovSelectedDate){ openOverviewMonth(date); return; }
        ovSelectedDate = date;
        paintOverviewSelection();
    };
    options.onHover = (event, elements) => { event.native.target.style.cursor = elements.length ? 'pointer' : ''; };
    overviewChart = new Chart(document.getElementById('ovChart').getContext('2d'), {type:'bar', data, options});
    overviewChart.$hero = true;
    overviewChart.$points = points;
    paintOverviewSelection();
}

let ovSelectedDate = null;

// Grafen vælger den nærmeste søjle, uanset hvor man trykker i den (søjlerne er smalle på en
// telefon). Et tryk et andet sted på siden fjerner valget igen.
document.addEventListener('click', e => {
    if(!ovSelectedDate || e.target.closest('#ovChart, #ovChartPick')) return;
    ovSelectedDate = null;
    if(overviewChart) paintOverviewSelection();
});

/** Åbner en søjles måned i Månedsoverblik. */
function openOverviewMonth(date){
    ovSelectedDate = null;
    showMonthOverview(Number(date.slice(0, 4)), Number(date.slice(5, 7)));
}

/** Markerer den valgte søjle med en ramme og skriver dens dato, beløb og "Se måneden" under grafen. */
function paintOverviewSelection(){
    const points = overviewChart.$points || [];
    const index = points.findIndex(h => h.date === ovSelectedDate);
    const ds = overviewChart.data.datasets[0];
    ds.borderWidth = points.map((_, i) => i === index ? 2 : 0);
    ds.borderColor = '#FFFFFF';
    overviewChart.update();
    const pick = document.getElementById('ovChartPick');
    pick.hidden = index < 0;
    if(index < 0){ pick.replaceChildren(); return; }
    const h = points[index];
    const month = new Date(h.date + 'T00:00:00').toLocaleDateString('da-DK', {month: 'long', year: 'numeric'});
    pick.replaceChildren(
        el('span', {textContent: `${formatDanishDate(h.date)}: ${DK.format(h.value)} kr.`}),
        el('button', {className: 'link-btn', type: 'button', textContent: `Se ${month} →`, onclick: () => openOverviewMonth(h.date)})
    );
}

/**
 * Linjen under et mål: hvornår det nås i dit tempo det seneste år (goalPace i calc.js), fx
 * "I dit tempo: jun. 2029" - kort, så den står ved beløbet på en telefon. Med en frist står
 * det, om det er før eller efter den.
 * @returns {HTMLElement}
 */
function goalPaceEl(pace){
    const [text, tone] =
        pace.kind === 'reached' ? ['Målet er nået', 'is-up']
        : pace.kind === 'noTrend' ? ['Dit tempo vises efter to månedsstatusser', '']
        : pace.kind === 'noProgress' ? ['Ingen fremgang det seneste år', '']
        : pace.months > 600 ? ['I dit tempo: over 50 år', pace.onTrack === false ? 'is-down' : '']
        : [`I dit tempo: ${monthsFromNow(pace.months)}${pace.onTrack === true ? ' – før fristen' : pace.onTrack === false ? ' – efter fristen' : ''}`,
            pace.onTrack === true ? 'is-up' : pace.onTrack === false ? 'is-down' : ''];
    return el('span', {className: 'ov-goal-pace' + (tone ? ' ' + tone : ''), textContent: text,
        attrs: pace.kind === 'eta' ? {title: 'Hvornår du når målet, hvis det fortsætter som det seneste år'} : {}});
}

const GOAL_RING_COLORS = ['var(--ring-1)', 'var(--ring-2)', 'var(--ring-3)'];

/**
 * Ringe som i Apple Fitness: én ring pr. mål (højst tre), den yderste først, fyldt efter fremskridt.
 * @param {number[]} shares fremskridt pr. mål, 0-1
 * @returns {SVGElement}
 */
function goalRingsSvg(shares){
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 128 128');
    svg.setAttribute('class', 'ov-rings');
    svg.setAttribute('aria-hidden', 'true');
    shares.forEach((share, i) => {
        const r = 56 - i * 15, length = 2 * Math.PI * r;
        [['var(--ring-track)', length], [GOAL_RING_COLORS[i], length * Math.min(1, share)]].forEach(([stroke, dash], k) => {
            if(k && dash <= 0) return;
            const c = document.createElementNS(NS, 'circle');
            Object.entries({cx:64, cy:64, r, fill:'none', stroke, 'stroke-width':13, 'stroke-linecap':'round', 'stroke-dasharray':`${dash} ${length + 1}`, transform:'rotate(-90 64 64)'})
                .forEach(([k2, v]) => c.setAttribute(k2, v));
            svg.appendChild(c);
        });
    });
    return svg;
}

/** "Mine mål" på oversigten: de første tre mål som ringe med fremskridt og tempo, eller en opfordring til at sætte ét. */
function renderOverviewGoals(){
    const box = document.getElementById('ovGoals');
    const goals = loadGoals().slice(0, 3);
    const history = readNetWorthHistory().slice().sort((a, b) => a.date.localeCompare(b.date));
    if(!goals.length){
        box.replaceChildren(el('p', {className:'empty-note'}, ['Sæt et mål, fx din første million, og følg hvor langt du er. ',
            el('button', {className:'link-btn', type:'button', textContent:'Sæt et mål', onclick: () => { showSection('formue'); openGoalDialog(); }})]));
        return;
    }
    const shares = [];
    const rows = goals.map((goal, i) => {
        const current = currentGoalValue(goal.metric);
        const pct = Math.max(0, Math.min(1, goal.target > 0 ? current / goal.target : 0));
        shares.push(pct);
        return el('div', {className:'ov-goal'}, [
            el('div', {className:'ov-row'}, [
                el('span', {className:'ov-goal-name'}, [el('span', {className:'ov-goal-dot', attrs:{style:`background:${GOAL_RING_COLORS[i]}`, 'aria-hidden':'true'}}), el('span', {textContent: goal.name})]),
                el('strong', {textContent: `${Math.round(pct * 100)} %`})]),
            el('div', {className:'ov-goal-sub'}, [el('span', {textContent: `${DK.format(current)} af ${DK.format(goal.target)} kr.`}),
                goalPaceEl(goalPace({target: goal.target, current, deadline: goal.deadline, today: todayIso(), trend: monthlyTrend(history, goal.metric)}))])
        ]);
    });
    box.replaceChildren(el('div', {className:'ov-goals-wrap'}, [goalRingsSvg(shares), el('div', {className:'ov-goals'}, rows)]));
}

/** Formuens fordeling som én samlet søjle med en forklaring under, sorteret efter størrelse. */
function renderOverviewSplit(figures){
    const box = document.getElementById('ovSplit');
    const rows = NET_WORTH_CATEGORIES.map(c => ({label: c.label, color: `var(${c.colorVar})`, value: figures[c.id]})).filter(r => r.value > 0).sort((a, b) => b.value - a.value);
    document.getElementById('ovSplitSub').textContent = figures.fromSnapshot ? `pr. ${shortDate(figures.date)}` : '';
    if(!rows.length){
        box.replaceChildren(el('p', {className:'empty-note'}, ['Udfyld dine aktiver for at se fordelingen. ', el('button', {className:'link-btn', type:'button', textContent:'Gå til Formue', onclick: () => showSection('formue')})]));
        return;
    }
    // Hver kategori har sin egen faste farve (samme som på Formue). I forklaringen står kun
    // kategoriens første ord (fx "Kontanter"); det fulde navn står i tooltippet.
    // Procenterne regnes af søjlens egen sum, så de passer til søjlen og giver 100 % -
    // også når et ældre datapunkts samlede formue ikke er lig summen af kategorierne.
    const total = rows.reduce((sum, r) => sum + r.value, 0);
    const parts = rows.map(r => ({...r, pct: Math.round(r.value / total * 100),
        short: r.label.split(' ')[0]}));
    const tip = p => `${p.label}: ${p.pct} % (${DK.format(p.value)} kr.)`;
    box.replaceChildren(
        el('div', {className:'ov-split-bar', attrs:{role:'img', 'aria-label': 'Fordeling: ' + parts.map(tip).join(', ')}},
            parts.map(p => el('div', {className:'ov-split-seg', attrs:{title: tip(p), style:`flex-grow:${p.value}; background:${p.color}`}}))),
        el('ul', {className:'ov-split-legend' + (parts.length >= 5 ? ' is-tight' : ''), attrs:{style:`--parts:${parts.length}`}}, parts.map(p => el('li', {className:'ov-split-item', attrs:{title: tip(p)}}, [
            el('span', {className:'ov-split-dot', attrs:{style:`background:${p.color}`, 'aria-hidden':'true'}}),
            el('strong', {textContent: `${p.pct} %`}),
            el('span', {textContent: p.short})
        ])))
    );
}

const YEAR_REVIEW_HIDDEN_KEY = 'yearReviewHidden';

/**
 * "Dit år i tal" øverst på Oversigt i januar: hvordan det forrige år gik (yearInNumbers i
 * calc.js) - nettoformuen og hvor meget af den var afkast, den bedste måned, måneder med
 * fremgang og porteføljens afkast.
 * Herfra åbnes hele året i Månedsoverblik, eller det deles som billede. × skjuler kortet til
 * næste januar.
 * @param {Object[]} nwHistory sorteret efter dato
 * @param {Object[]} ptHistory sorteret efter dato
 * @param {string} [today] ISO-dato (til test)
 */
function renderOverviewYearReview(nwHistory, ptHistory, today = todayIso()){
    const panel = document.getElementById('ovYearReview');
    let hidden = null;
    try{ hidden = localStorage.getItem(YEAR_REVIEW_HIDDEN_KEY); } catch(e){}
    const year = yearReviewYear(today, hidden);
    const info = year && yearInNumbers(nwHistory, ptHistory, year);
    panel.hidden = !info;
    if(!info) return;

    const tone = n => n > 0 ? 'is-up' : n < 0 ? 'is-down' : '';
    const fact = (label, value, cls = '') => el('div', {className: 'year-fact'}, [el('dt', {textContent: label}), el('dd', {className: cls, textContent: value})]);
    const p = info.portfolio;
    const split = savingsVsReturns(nwHistory, ptHistory, year, null);
    const verb = info.change > 0 ? 'steg' : info.change < 0 ? 'faldt' : 'stod stille';
    const hide = () => {
        try{ localStorage.setItem(YEAR_REVIEW_HIDDEN_KEY, String(year)); } catch(e){}
        renderOverviewYearReview(nwHistory, ptHistory, today);
        notify('Kortet er skjult til næste januar. Året står stadig i Månedsoverblik.', {actionLabel: 'Fortryd', onAction: () => {
            try{ localStorage.setItem(YEAR_REVIEW_HIDDEN_KEY, hidden ?? ''); } catch(e){}
            renderOverviewYearReview(nwHistory, ptHistory, today);
        }});
    };
    panel.replaceChildren(
        el('div', {className: 'panel-title-row'}, [
            el('h2', {className: 'panel-title', id: 'ovYearReviewTitle', textContent: `Dit ${year} i tal`}),
            el('button', {className: 'year-review-close', type: 'button', textContent: '×', attrs: {'aria-label': `Skjul Dit ${year} i tal`, title: 'Skjul'}, onclick: hide})
        ]),
        el('p', {className: 'year-lead'}, [`Din nettoformue ${verb} `,
            el('strong', {className: tone(info.change), textContent: `${formatSignedKr(info.change).replace(/^[+−]/, '')}${info.pct !== null ? ` (${formatSignedPct(info.pct)})` : ''}`}),
            // Hvor meget af stigningen var afkast (savingsVsReturns i calc.js) - kun når det er en del af den.
            split && split.returns > 0 && split.returns < info.change ? ` i ${year} – ${DK.format(split.returns)} kr. af det var afkast.` : ` i ${year}.`]),
        el('dl', {className: 'year-facts'}, [
            info.best ? fact('Bedste måned', stepLabel(info.best, false)) : '',
            fact('Måneder med fremgang', `${info.ups} af ${info.steps}`),
            p ? fact('Porteføljens afkast', p.pct !== null ? formatSignedPct(p.pct) : formatSignedKr(p.gain), tone(p.gain)) : ''
        ].filter(Boolean)),
        el('div', {className: 'year-review-actions'}, [
            el('button', {className: 'btn btn-secondary btn-sm', type: 'button', textContent: `Se hele ${year}`, onclick: () => showMonthOverview(year, null)}),
            el('button', {className: 'link-btn', type: 'button', textContent: 'Del som billede', onclick: () => openYearShare(info)})
        ])
    );
}

const NEXT_STEPS_HIDDEN_KEY = 'nextStepsHidden';

/** @returns {Object<string, number>} skjulte skridt: nøgle -> skjult indtil (ms) */
function readHiddenSteps(){
    try{ return JSON.parse(localStorage.getItem(NEXT_STEPS_HIDDEN_KEY) || '{}') || {}; } catch(e){ return {}; }
}

const SKAT_LINKS = {
    annual: 'https://skat.dk/borger/aarsopgoerelse',
    preliminary: 'https://skat.dk/borger/forskudsopgoerelse'
};

/** Lille kalender til mærket på en kalenderpåmindelse. */
function calendarIconSvg(){
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
    Object.entries({viewBox:'0 0 16 16', fill:'none', stroke:'currentColor', 'stroke-width':1.6, 'stroke-linecap':'round', 'aria-hidden':'true'})
        .forEach(([k, v]) => svg.setAttribute(k, v));
    const rect = document.createElementNS(NS, 'rect');
    Object.entries({x:2, y:3, width:12, height:11, rx:2.2}).forEach(([k, v]) => rect.setAttribute(k, v));
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', 'M2 6.5h12M5.5 1.6v2.6M10.5 1.6v2.6');
    svg.append(rect, path);
    return svg;
}

/**
 * Kalenderpåmindelserne (calendarReminders i calc.js) som skridt: et mærke med fristen, en
 * kort tekst med årets tal fra calc.js og én knap. Ordlyden er generel viden ("Mange …"), ikke råd.
 * Hvilke der vises, afhænger af brugerens tal: aktier (Formue, Portefølje eller Skattegrænse),
 * pension på Formue, og om man er i gang med appen.
 * @returns {{key:string, text:(string|Node)[], when:string, label:string, action?:Function, href?:string}[]}
 */
function calendarSteps({figures, hasPortfolio, engaged, today = todayIso()}){
    const tracker = typeof loadTaxTracker === 'function' ? loadTaxTracker() : {};
    const trackerYear = y => { const d = tracker.years?.[y]; return d && Object.keys(d).length ? d : null; };
    const income = d => taxLimitStatus({...d, married: !!tracker.married});
    // Skattegrænse gemmer tallene under kalenderåret (PAGE_YEAR), ligesom påmindelserne regner med det.
    const thisYear = trackerYear(Number(today.slice(0, 4)));
    const stocks = figures.netCatAktier > 0 || hasPortfolio || !!thisYear;
    const pension = figures.netCatPension > 0;
    const kr = n => `${DK.format(n)} kr.`;
    const strong = text => el('strong', {textContent: text});
    const dayMonth = iso => new Date(iso + 'T00:00:00').toLocaleDateString('da-DK', {day: 'numeric', month: 'long'});
    const openAccounts = () => showLearnSection(1, 'guideAccounts');

    return calendarReminders({today, taxYear: TAX_YEAR, stocks, pension, engaged, taxRoom: thisYear ? income(thisYear).room : null}).map(r => {
        const step = {key: r.key};
        const rulesAreThisYear = TAX_YEAR === r.year;
        if(r.id === 'realize'){
            const limit = tracker.married ? TAX_LIMIT_27 * 2 : TAX_LIMIT_27;
            Object.assign(step, {when: 'Inden nytår', label: 'Åbn Skattegrænse', action: () => showTool(7),
                text: thisYear
                    ? ['Du har ', strong(kr(income(thisYear).room)), ` plads til ${pctNumber(AKT_TAX_LOW)} % i ${r.year}. Mange realiserer gevinst op til grænsen, før året slutter.`]
                    : [`Aktieindkomst op til ${kr(limit)} beskattes med ${pctNumber(AKT_TAX_LOW)} % i ${r.year}. Mange tjekker før nytår, om de vil realisere gevinst.`]});
        } else if(r.id === 'pension'){
            Object.assign(step, {when: 'Inden 31. december', label: 'Se grænserne', action: openAccounts,
                text: [`Indbetalinger til privat ratepension tæller i det år, banken bogfører dem${rulesAreThisYear ? ` – op til ${kr(PENSION_LIMITS.ratepension)} i ${r.year}` : ''}. Mange banker har en tidligere frist.`]});
        } else if(r.id === 'preliminary'){
            Object.assign(step, {when: 'Klar i TastSelv', label: 'Åbn skat.dk', href: SKAT_LINKS.preliminary,
                text: [`Forskudsopgørelsen for ${r.forYear} er klar. Mange tjekker løn, fradrag og pension, så skatten passer fra januar.`]});
        } else if(r.id === 'newRules'){
            // "Hævet til", når sidste års loft står i tabellen over satser og var lavere.
            const before = typeof TAX_RULES !== 'undefined' ? TAX_RULES[r.year - 1] : null;
            const raised = before && before.askDepositLimit < ASK_DEPOSIT_LIMIT;
            Object.assign(step, {when: `Nyt i ${r.year}`, label: 'Se satserne', action: openAccounts,
                text: stocks
                    ? [`${raised ? `ASK-loftet er hævet til ${kr(ASK_DEPOSIT_LIMIT)}` : `ASK-loftet er ${kr(ASK_DEPOSIT_LIMIT)} i ${r.year}.`} Hvad du kan indskyde i år, regnes ud fra kontoens værdi 31. december.`]
                    : [`Loftet for fradrag på ratepension er ${kr(PENSION_LIMITS.ratepension)} i ${r.year}. Det gælder både det, du selv indbetaler, og det, der går via arbejdsgiveren.`]});
        } else if(r.id === 'annual'){
            // Har man brugt Skattegrænse sidste år, står tallet ved siden af årsopgørelsen.
            const last = trackerYear(r.forYear), amount = last ? income(last).amount : 0;
            Object.assign(step, {when: `Frist ${dayMonth(r.deadline)}`, label: 'Åbn skat.dk', href: SKAT_LINKS.annual,
                text: [`Årsopgørelsen for ${r.forYear} er klar. Mange tjekker aktier, fradrag og pension.`,
                    // kr() slutter med "kr.", så sætningen får ikke et punktum mere.
                    ...(amount > 0 ? [' I Skattegrænse står din aktieindkomst til ', strong(kr(amount))]
                        : amount < 0 ? [' I Skattegrænse står du med et tab på ', strong(kr(-amount))] : [])]});
        } else if(r.id === 'annualDeadline'){
            const what = `rette årsopgørelsen for ${r.forYear}`;
            Object.assign(step, {when: `Frist ${dayMonth(r.deadline)}`, label: 'Åbn skat.dk', href: SKAT_LINKS.annual,
                text: [r.daysLeft === 0 ? `I dag er sidste dag for at ${what}.`
                    : r.daysLeft === 1 ? `I morgen lukker fristen for at ${what}.`
                    : `Om ${r.daysLeft} dage lukker fristen for at ${what}.`]});
        }
        return step;
    });
}

/**
 * "Næste skridt": højst fire konkrete ting at gøre nu, vigtigste først. Skridt forsvinder af
 * sig selv, når de er gjort, og kan skjules med ×. Hvor længe afhænger af skridtet: månedens
 * status kommer igen næste måned, backup efter 30 dage (7 i Safari på iPhone og iPad),
 * Safari-skridtet efter 30 dage, nødopsparingen efter 90 dage, og "kom i gang"-skridtene
 * (formue, budget, mål) bliver væk. Kalenderpåmindelserne (frister for skat og pension) står
 * efter månedens status og skjules resten af året. Er der intet tilbage, skjules kortet.
 */
function renderOverviewNext(state){
    const {hasNetWorth, budgetSum, months, figures, hasPortfolio} = state;
    const steps = [];
    const add = (key, hideFor, text, label, action) => steps.push({key, hideFor, text, label, action});
    const safari = isSafariTab();
    // Safari kan slette tallene efter 7 dage uden brug; appen på hjemmeskærmen er undtaget (pwa.js).
    // Kommer igen 30 dage efter ×, for risikoen er der stadig.
    if(safari && hasUserData()) add('safari', 30, 'Du bruger Økonomis i Safari. Safari sletter selv data fra sider, du ikke har brugt i 7 dage – læg appen på hjemmeskærmen, så sker det ikke.', 'Sådan gør du', () => openKeepDataDialog());
    if(typeof monthlyReminderState !== 'undefined' && (monthlyReminderState?.due || monthlyReminderState?.snoozed)){
        const month = new Date(monthlyReminderState.month + '-15').toLocaleDateString('da-DK', {month:'long'});
        // Skjules for denne måned: nøglen indeholder måneden, så næste måned er et nyt skridt.
        add(`status:${monthlyReminderState.month}`, 'forever', `Gem dine tal for ${month}.`, 'Gem status', () => openMonthlyStatusFromReminder());
    }
    // Nøglen indeholder året, så "forever" betyder resten af året.
    const engaged = hasNetWorth || budgetSum > 0 || hasUserData();
    calendarSteps({figures, hasPortfolio, engaged}).forEach(step => steps.push({...step, hideFor: 'forever'}));
    if(!hasNetWorth) add('formue', 'forever', 'Skriv dine aktiver og din gæld ind.', 'Udfyld formue', () => showSection('formue'));
    if(budgetSum <= 0) add('budget', 'forever', 'Byg dit budget – så kan resten af siden regne med dine udgifter.', 'Byg budget', () => showSection('budget'));
    if(months !== null && months < 3) add('buffer', 90, 'Din nødopsparing dækker under 3 måneders udgifter.', 'Se nødopsparing', () => showSection('formue'));
    if(!loadGoals().length && hasNetWorth) add('goal', 'forever', 'Sæt et mål for din formue eller dine aktier.', 'Sæt mål', () => { showSection('formue'); openGoalDialog(); });
    const lastBackup = parseInt(localStorage.getItem('lastBackupAt'), 10);
    const backupDays = backupRemindDays(safari);
    if(hasUserData() && (isNaN(lastBackup) || Date.now() - lastBackup > backupDays * DAY_MS)) add('backup', backupDays, 'Tag en backup i indstillingerne, så dine tal ikke går tabt.', 'Åbn indstillinger', () => toggleSettings(true, 'data'));

    const hidden = readHiddenSteps();
    const visible = steps.filter(step => !(hidden[step.key] > Date.now())).slice(0, 4);
    const hide = step => {
        const before = readHiddenSteps();
        const next = {...before, [step.key]: step.hideFor === 'forever' ? Number.MAX_SAFE_INTEGER : Date.now() + step.hideFor * DAY_MS};
        try{ localStorage.setItem(NEXT_STEPS_HIDDEN_KEY, JSON.stringify(next)); } catch(e){}
        renderOverviewNext(state);
        notify(step.when ? 'Påmindelsen er skjult resten af året.' : 'Skridtet er skjult.', {actionLabel: 'Fortryd', onAction: () => {
            try{ localStorage.setItem(NEXT_STEPS_HIDDEN_KEY, JSON.stringify(before)); } catch(e){}
            renderOverviewNext(state);
        }});
    };
    document.getElementById('ovNextPanel').hidden = !visible.length;
    document.getElementById('ovNext').replaceChildren(...visible.map(step => {
        // Kalenderpåmindelser har et mærke med fristen over teksten, og teksten kan have et fremhævet beløb.
        const text = step.when
            ? el('span', {className: 'ov-next-text'}, [
                el('span', {className: 'ov-next-when'}, [calendarIconSvg(), step.when]),
                el('span', {className: 'ov-next-body'}, step.text)])
            : el('span', {className: 'ov-next-text', textContent: step.text});
        const plain = step.when ? text.lastChild.textContent : step.text;
        // Et link til skat.dk åbner i en ny fane; resten er knapper i appen.
        const action = step.href
            ? el('a', {className: 'btn btn-secondary btn-sm', href: step.href, target: '_blank', rel: 'noopener',
                attrs: {'aria-label': `${step.label} (åbner i en ny fane)`}}, [step.label, el('span', {className: 'ov-next-ext', textContent: '↗', attrs: {'aria-hidden': 'true'}})])
            : el('button', {className: 'btn btn-secondary btn-sm', type: 'button', textContent: step.label, onclick: step.action});
        return el('li', {className: step.when ? 'is-calendar' : '', attrs: {'data-step': step.key}}, [
            text,
            action,
            el('button', {className: 'ov-next-hide', type: 'button', textContent: '×', attrs: {'aria-label': `Skjul: ${plain}`, title: 'Skjul'}, onclick: () => hide(step)})
        ]);
    }));
    applyOverviewLayout();   // et tomt "Næste skridt" kan efterlade en tom kolonne
}

document.addEventListener('DOMContentLoaded', () => {
    if(document.getElementById('section-overview').style.display !== 'none') renderOverview();
});
