/**
 * @file Formue: aktiver og gæld, nettoformue og likvid formue, daterede
 * datapunkter (historik), formuesammensætning over tid, rekord og
 * milepæle, og sammenligning med andre danskere på samme alder. Felterne
 * gemmes under 'netWorthData', historikken under 'netWorthHistory'.
 */

const NET_WORTH_CATEGORIES = [
    {id:'netCatKontanter', label:'Kontanter & opsparingskonti', colorVar:'--cat-kontanter', liquid:true},
    {id:'netCatAktier', label:'Aktier & værdipapirer', colorVar:'--cat-aktier', liquid:true},
    {id:'netCatPension', label:'Pension', colorVar:'--cat-pension', liquid:false},
    {id:'netCatFrivaerdi', label:'Friværdi i bolig', colorVar:'--cat-frivaerdi', liquid:false},
    {id:'netCatAndet', label:'Andet', colorVar:'--cat-andet', liquid:false}
];
// Hver kategori har samme farve overalt (Oversigt, Formue, sammensætningen), læst fra
// temaets --cat-* variabler, så den også passer i mørkt tema.
NET_WORTH_CATEGORIES.forEach(c => Object.defineProperty(c, 'color', {get: () => getCSSVar(c.colorVar)}));
const MILESTONES = [100000, 250000, 500000, 1000000, 2000000, 5000000];

const netWorthCtx = document.getElementById('netWorthChart').getContext('2d');
let netWorthChart = new Chart(netWorthCtx, {
    type:'doughnut',
    data:{
        labels: NET_WORTH_CATEGORIES.map(c => c.label),
        datasets:[{
            data: NET_WORTH_CATEGORIES.map(() => 0),
            backgroundColor: NET_WORTH_CATEGORIES.map(c => c.color),
            themeVars: NET_WORTH_CATEGORIES.map(c => c.colorVar),
            borderColor:CHART_COLOR('--panel'),
            borderWidth:2
        }]
    },
    options:{
        responsive:true,
        maintainAspectRatio:false,
        plugins:{
            legend:{
                display:true,
                position:'bottom',
                labels:{
                    color:CHART_COLOR('--muted'), font:{family:getCSSVar('--font-sans'), size:11}, boxWidth:12, padding:12,
                    generateLabels: chart => {
                        const base = Chart.overrides.doughnut.plugins.legend.labels.generateLabels(chart);
                        const data = chart.data.datasets[0].data;
                        const total = data.reduce((a, b) => a + b, 0);
                        return base.map((item, i) => ({...item, fontColor: chart.options.plugins.legend.labels.color,
                            text: total > 0 ? `${item.text} ${Math.round(data[i] / total * 100)} %` : item.text}));
                    }
                }
            },
            tooltip:{
                backgroundColor:CHART_COLOR('--tooltip-bg'),
                borderColor:CHART_COLOR('--border'),
                borderWidth:1,
                titleColor:CHART_COLOR('--text'),
                bodyColor:CHART_COLOR('--text'),
                callbacks:{ label: c => {
                    const total = c.dataset.data.reduce((a, b) => a + b, 0);
                    return `${c.label}: ${DK.format(c.raw)} kr. (${total > 0 ? Math.round(c.raw / total * 100) : 0} %)`;
                }}
            }
        }
    }
});

/**
 * Gemmer felternes aktuelle værdier.
 */
function saveNetWorthToStorage(){
    const data = { netDebt: document.getElementById('netDebt').value };
    NET_WORTH_CATEGORIES.forEach(cat => data[cat.id] = document.getElementById(cat.id).value);
    localStorage.setItem('netWorthData', JSON.stringify(data));
}

/**
 * Genindlæser felterne. Ugyldige gemte data ignoreres.
 */
function loadNetWorthFromStorage(){
    const raw = localStorage.getItem('netWorthData');
    if(!raw) return;
    try{
        const data = JSON.parse(raw);
        NET_WORTH_CATEGORIES.forEach(cat => {
            if(data[cat.id] !== undefined) document.getElementById(cat.id).value = data[cat.id];
        });
        if(data.netDebt !== undefined) document.getElementById('netDebt').value = data.netDebt;
    } catch(e){
        // Korrupt eller ugyldig data i localStorage - ignorér, og start forfra
    }
}

/**
 * Tallene, Formue-siden regner med: felterne, eller det seneste
 * datapunkt, hvis felterne er tomme (se pickNetWorthFigures i calc.js).
 */
function currentNetWorthFigures(){
    const fields = {debt: parseFloat(document.getElementById('netDebt').value) || 0};
    NET_WORTH_CATEGORIES.forEach(cat => { fields[cat.id] = parseFloat(document.getElementById(cat.id).value) || 0; });
    return pickNetWorthFigures(fields, readNetWorthHistory());
}

/** @returns {number} aktiver minus gæld */
function computeLiveNetWorth(){
    return currentNetWorthFigures().value;
}

/** @returns {number} summen af de likvide aktiver (kontanter og aktier) */
function computeLiveLiquidTotal(){
    return currentNetWorthFigures().liquid;
}

/** Viser, når tallene kommer fra et datapunkt, med en knap til at hente dem ind i felterne. */
function renderNetWorthSourceNote(figures){
    const note = document.getElementById('netWorthSourceNote');
    let dismissed = false;
    try{ dismissed = localStorage.getItem('sourceNoteDismissed') === '1'; } catch(e){}
    note.hidden = !figures.fromSnapshot || dismissed;
    if(note.hidden) return;
    note.replaceChildren(
        el('span', {}, [
            `Tallene er fra din seneste status (${formatDanishDate(figures.date)}). `,
            el('button', {className:'link-btn', type:'button', textContent:'Hent dem ind i felterne', onclick: () => {
                NET_WORTH_CATEGORIES.forEach(cat => { document.getElementById(cat.id).value = figures[cat.id]; });
                document.getElementById('netDebt').value = figures.debt;
                updateNetWorth();
                markSaved('netWorthSaveStatus');
            }})
        ]),
        // Lukkes for altid på denne enhed - forklaringen er kun nyttig første gang.
        el('button', {className:'note-close', type:'button', textContent:'✕', attrs:{'aria-label':'Luk'}, onclick: () => {
            try{ localStorage.setItem('sourceNoteDismissed', '1'); } catch(e){}
            note.hidden = true;
        }})
    );
}

// Sjove, omtrentlige priser - juster frit efter smag. Bruges kun til
// "din formue svarer til X ting"-sammenligningen, ikke til noget seriøst.
const FUN_ITEMS = [
    {emoji:'🍌', label:'bananer', price:3},
    {emoji:'📱', label:'iPhone 18 Pro', price:10999},
    {emoji:'🏢', label:'m² lejlighed i Kbh K', price:85760},
    {emoji:'🚗', label:'Fiat 500 (2026)', price:189990},
    {emoji:'🏎️', label:'Porsche 911 GT3 RS med danske afgifter', price:4910783}
];

/**
 * Den lette "din formue svarer til n bananer/iPhones/..."-liste.
 * @param {number} netWorth
 */
function renderPurchasingPower(netWorth){
    const container = document.getElementById('purchasingPowerContainer');
    if(netWorth <= 0){
        container.innerHTML = '<span style="color:var(--muted);">Udfyld dine aktiver ovenfor for at se det her.</span>';
        return;
    }
    container.innerHTML = FUN_ITEMS.map(item => {
        const qty = netWorth / item.price;
        const qtyDisplay = qty >= 10 ? Math.round(qty).toLocaleString('da-DK') : qty.toFixed(1).replace('.', ',');
        return `<div class="fun-item"><span class="fun-emoji">${item.emoji}</span><strong>${qtyDisplay}</strong> ${item.label}</div>`;
    }).join('');
}

/**
 * Opdaterer placeringen i forhold til aldersgruppen (CEPOS-tabellen i calc.js)
 * og købekraft-listen.
 */
function updateWealthComparison(){
    const figures = currentNetWorthFigures();
    const netWorth = figures.value;
    const pension = figures.netCatPension;
    const comparable = comparableNetWorth(netWorth, pension);
    const age = readNumber('wealthAge', 30);
    const row = findWealthRow(age);
    const percentile = estimatePercentile(comparable, row);

    document.getElementById('wealthCompareValue').textContent = DK.format(comparable) + ' kr.';
    document.getElementById('wealthCompareSub').textContent = pension > 0
        ? `pension talt med efter 40 % skat (${DK.format(netWorth)} kr. før)`
        : 'som CEPOS opgør den';
    document.getElementById('wealthPercentile').textContent = 'Top ' + Math.max(1, 100 - percentile) + '%';
    document.getElementById('wealthPercentileSub').textContent = `du har mere end ca. ${percentile}% af dem på ${row.age} år`;
    document.getElementById('wealthMedian').textContent = DK.format(row.p50) + ' kr.';
    document.getElementById('wealthAverage').textContent = `Gennemsnit: ${DK.format(row.avg)} kr.`;

    renderPurchasingPower(netWorth);
}

/**
 * Hele CEPOS-tabellen i en dialog, med din alder fremhævet og rullet frem.
 */
function openWealthTable(){
    const age = findWealthRow(readNumber('wealthAge', 30)).age;
    const cols = [['avg', 'Gns.'], ['p10', 'Bund 10 %'], ['p25', 'Bund 25 %'], ['p50', 'Median'], ['p75', 'Top 25 %'], ['p90', 'Top 10 %'], ['p95', 'Top 5 %'], ['p99', 'Top 1 %']];
    const body = el('tbody', {}, CEPOS_WEALTH_TABLE.map(r => el('tr', {className: r.age === age ? 'is-highlight' : ''}, [
        el('td', {textContent: r.age + ' år'}),
        ...cols.map(([k]) => el('td', {textContent: DK.format(r[k])}))
    ])));
    const content = el('div', {className:'wealth-dialog'}, [
        el('p', {className:'dialog-hint', textContent:`Nettoformue i kr. for hver alder. Din alder (${age} år) er fremhævet. Grænserne betyder fx, at 10 % af alle ${age}-årige har mindst det beløb, der står under "Top 10 %".`}),
        el('div', {className:'data-table-wrap wealth-table-wrap'}, [
            el('table', {className:'data-table'}, [
                el('thead', {}, [el('tr', {}, [el('th', {textContent:'Alder'}), ...cols.map(([, label]) => el('th', {textContent: label}))])]),
                body
            ])
        ]),
        el('p', {className:'explainer'}, [
            `CEPOS-beregninger på Danmarks Statistiks personregistre: ${CEPOS_SOURCE.dataYear}-data opregnet til ${CEPOS_SOURCE.level}-niveau med lønudviklingen. Pensionen er opgjort efter en beregnet skat på 40 %. Afrundet til nærmeste 1.000 kr. `,
            el('a', {href: CEPOS_SOURCE.url, target:'_blank', rel:'noopener', textContent:'Se kilden hos CEPOS'}), '.'
        ])
    ]);
    const {dialog} = openDialog({title:'Formue efter alder', content, wide:true});
    dialog.classList.add('dialog-table');   // bred nok til hele tabellen uden vandret scroll
    makeTablesKeyboardScrollable(dialog);
    dialog.querySelector('tr.is-highlight')?.scrollIntoView({block:'center'});
}

/**
 * Hvor mange måneders udgifter kontanterne dækker. Udgifterne er budgettets
 * sum minus opsparingsposterne.
 */
function updateEmergencyFund(){
    const cash = currentNetWorthFigures().netCatKontanter;
    const {sum, groupSums} = budgetSummary(getBudgetCategories(), loadBudgetItems());
    const expenses = sum - groupSums.opsparing;
    const months = emergencyFundMonths(cash, expenses);
    const monthsEl = document.getElementById('bufferMonths');
    const text = document.getElementById('bufferText');
    const fill = document.getElementById('bufferFill');
    if(months === null){
        monthsEl.textContent = '–';
        text.replaceChildren('Udfyld dit budget for at se, hvor mange måneders udgifter dine kontanter dækker. ',
            el('button', {className:'link-btn', type:'button', textContent:'Gå til budget', onclick: () => showSection('budget')}));
        fill.style.width = '0%';
        return;
    }
    monthsEl.textContent = `${months.toFixed(1).replace('.', ',')} ${months >= 0.95 && months < 1.05 ? 'måned' : 'måneder'}`;
    monthsEl.classList.toggle('negative', months < 3);
    const verdict = months >= 6 ? 'Solid buffer' : months >= 3 ? 'Inden for anbefalingen' : 'Under anbefalingen';
    // Kort: de to tal, beregningen bygger på, og vurderingen. Forklaringen står under "Hvorfor 3–6 måneder?".
    text.replaceChildren(
        el('span', {className:'buffer-fact'}, ['Kontanter: ', el('strong', {textContent: `${DK.format(cash)} kr.`})]),
        el('span', {className:'buffer-fact'}, ['Udgifter: ', el('strong', {textContent: `${DK.format(expenses)} kr./md.`})]),
        el('span', {className:`buffer-verdict ${months >= 3 ? 'is-ok' : 'is-low'}`, textContent: verdict})
    );
    // Skalaen går til 9 mdr., så den anbefalede zone (3-6) står i midten, og man kan se, når man er over.
    fill.style.width = Math.min(100, months / 9 * 100) + '%';
}

let walletOpen = 0;   // hvilket kort i tegnebogen der er foldet ud (telefon)

/**
 * Kategorierne som kort i en tegnebog: værdi, andel af aktiverne, ændringen siden den
 * forrige månedsstatus og en lille kurve over de seneste 12 statusser. På en telefon ligger
 * kortene i en stak, og et tryk folder et kort ud; på bredere skærme står de på række (CSS).
 * @param {object} figures currentNetWorthFigures()
 */
function renderWallet(figures){
    const box = document.getElementById('nwWallet');
    if(!box) return;
    const history = readNetWorthHistory().slice().sort((a, b) => a.date.localeCompare(b.date));
    // Sammenlign med statussen før de viste tal: den forrige, hvis tallene er den seneste status.
    const base = figures.fromSnapshot ? history.filter(h => h.date < figures.date).at(-1) : history.at(-1);
    const cards = NET_WORTH_CATEGORIES.map(c => ({id: c.id, label: c.label, value: figures[c.id] || 0, key: c.id}))
        .concat([{id: 'netDebt', label: 'Gæld', value: figures.debt || 0, key: 'debt'}])
        .filter(c => c.value > 0);
    if(!cards.length){ box.replaceChildren(); box.style.height = ''; return; }
    walletOpen = Math.min(walletOpen, cards.length - 1);
    const STEP = 60, FULL = 168, n = cards.length, last = n - 1;
    const NS = 'http://www.w3.org/2000/svg';
    const spark = key => {
        const vals = history.slice(-12).map(h => h[key] || 0);
        if(!figures.fromSnapshot) vals.push(key === 'debt' ? figures.debt : figures[key]);
        const svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('viewBox', '0 0 300 44'); svg.setAttribute('preserveAspectRatio', 'none');
        svg.setAttribute('class', 'wallet-spark'); svg.setAttribute('aria-hidden', 'true');
        if(vals.length > 1){
            const lo = Math.min(...vals), hi = Math.max(...vals);
            const path = document.createElementNS(NS, 'path');
            path.setAttribute('d', 'M' + vals.map((v, i) => `${(i * 300 / (vals.length - 1)).toFixed(1)},${(hi === lo ? 22 : 4 + (1 - (v - lo) / (hi - lo)) * 36).toFixed(1)}`).join('L'));
            Object.entries({fill:'none', stroke:'currentColor', 'stroke-width':2.25, 'stroke-linecap':'round', 'stroke-linejoin':'round', 'vector-effect':'non-scaling-stroke'}).forEach(([k, v]) => path.setAttribute(k, v));
            svg.appendChild(path);
        }
        return svg;
    };
    box.style.height = ((n - 1) * STEP + FULL + (walletOpen < last ? FULL - STEP : 0)) + 'px';
    box.replaceChildren(...cards.map((c, i) => {
        const debt = c.id === 'netDebt';
        const amount = `${debt ? '−' : ''}${DK.format(c.value)} kr.`;
        const share = debt || !figures.assets ? '' : `${Math.round(c.value / figures.assets * 100)} %`;
        const prev = base ? (base[c.key] || 0) : null;
        const change = prev === null ? '' : `${formatSignedKr(debt ? prev - c.value : c.value - prev).replace(' kr.', '')} siden ${new Date(base.date + 'T00:00:00').toLocaleDateString('da-DK', {day:'numeric', month:'short'})}`;
        const tucked = i !== walletOpen && i !== last;
        return el('button', {className: 'wallet-card' + (tucked ? ' is-tucked' : ''), type: 'button',
            attrs: {'data-cat': c.id, 'aria-expanded': String(!tucked), 'aria-label': `${c.label}: ${amount}${share ? `, ${share} af aktiverne` : ''}`,
                style: `top:${i * STEP + (i > walletOpen ? FULL - STEP : 0)}px`},
            onclick: () => { walletOpen = i; renderWallet(currentNetWorthFigures()); }}, [
            el('span', {className: 'wallet-head'}, [el('span', {textContent: c.label.split(' ')[0]}), el('span', {className: 'wallet-share', textContent: share}), el('span', {className: 'wallet-head-value', textContent: amount})]),
            el('span', {className: 'wallet-value', textContent: amount}),
            el('span', {className: 'wallet-sub', textContent: change}),
            spark(c.key)
        ]);
    }));
}

/**
 * Genberegner nøgletal, doughnut-grafen og sammenligningen ud fra felterne,
 * og gemmer dem. Kaldes ved hver ændring.
 */
function updateNetWorth(){
    const figures = currentNetWorthFigures();
    const values = NET_WORTH_CATEGORIES.map(cat => figures[cat.id]);
    const {assets: assetsTotal, liquid: liquidTotal, debt, value: netWorth} = figures;
    renderNetWorthSourceNote(figures);
    renderWallet(figures);

    document.getElementById('netAssetsTotal').textContent = DK.format(assetsTotal) + ' kr.';
    document.getElementById('netLiquidTotal').textContent = DK.format(liquidTotal) + ' kr.';
    document.getElementById('netDebtTotal').textContent = DK.format(debt) + ' kr.';
    const netWorthEl = document.getElementById('netWorthTotal');
    netWorthEl.textContent = DK.format(netWorth) + ' kr.';
    netWorthEl.classList.toggle('negative', netWorth < 0);

    netWorthChart.data.datasets[0].data = values;
    netWorthChart.update();
    document.getElementById('netWorthChartEmpty').style.display = assetsTotal > 0 ? 'none' : 'flex';
    saveNetWorthToStorage();
    renderRecordAndMilestones();
    updateWealthComparison();
    updateEmergencyFund();
    if(typeof renderGoals === 'function') renderGoals();
}

const NET_WORTH_INPUT_IDS = NET_WORTH_CATEGORIES.map(c => c.id).concat(['netDebt']);

/**
 * Nulstiller alle felter efter bekræftelse - med fortryd. Historikken bevares.
 */
async function resetNetWorth(){
    const ok = await confirmDialog({
        title:'Nulstil formuefelterne?',
        message:'Felterne for aktiver og gæld sættes til 0. Din gemte formuehistorik bevares, og har du gemt en månedsstatus, viser siden den seneste, indtil du udfylder felterne igen.',
        confirmLabel:'Nulstil', danger:true
    });
    if(!ok) return;
    const previous = NET_WORTH_INPUT_IDS.map(id => [id, document.getElementById(id).value]);
    NET_WORTH_INPUT_IDS.forEach(id => document.getElementById(id).value = 0);
    updateNetWorth();
    notify('Formuefelterne er nulstillet.', {actionLabel:'Fortryd', onAction: () => {
        previous.forEach(([id, v]) => document.getElementById(id).value = v);
        updateNetWorth();
    }});
}

loadNetWorthFromStorage();
// Alderen i "Hvor rig er jeg?" huskes, så den ikke springer tilbage til standarden ved hver indlæsning.
try{
    const savedAge = localStorage.getItem('wealthAge');
    if(savedAge !== null && savedAge.trim() !== '') document.getElementById('wealthAge').value = savedAge;
} catch(e){ /* intet gemt */ }
NET_WORTH_INPUT_IDS.forEach(id => document.getElementById(id).addEventListener('input', () => {
    updateNetWorth();
    markSaved('netWorthSaveStatus');
}));
document.getElementById('wealthAge').addEventListener('input', () => {
    const age = document.getElementById('wealthAge').value.trim();
    // Kun gyldige aldre gemmes - et halvt skrevet tal skal ikke overskrive den gemte alder.
    if(/^\d{1,3}$/.test(age)) localStorage.setItem('wealthAge', age);
    updateWealthComparison();
});
updateNetWorth();

let netWorthHistoryChart = null;

/** @returns {Object[]} de gemte datapunkter, sorteret efter dato */
function readNetWorthHistory(){
    try{ return JSON.parse(localStorage.getItem('netWorthHistory') || '[]'); }
    catch(e){ return []; }
}

/** @param {Object[]} history */
function writeNetWorthHistory(history){
    localStorage.setItem('netWorthHistory', JSON.stringify(history));
}

// Felterne i et datapunkt, som de vises når et punkt overskrives.
const NET_WORTH_FIELDS = [
    ['netCatKontanter', 'Kontanter'], ['netCatAktier', 'Aktier'], ['netCatPension', 'Pension'],
    ['netCatFrivaerdi', 'Friværdi'], ['netCatAndet', 'Andet'], ['debt', 'Gæld'], ['value', 'Nettoformue']
];

/**
 * Bygger et datapunkt ud fra tal for hver kategori og gælden.
 * @param {string} date ISO-dato
 * @param {{netCatKontanter:number, netCatAktier:number, netCatPension:number, netCatFrivaerdi:number, netCatAndet:number, debt:number}} amounts
 * @returns {Object} med nettoformue (value) og likvid formue (liquid) udregnet
 */
function buildNetWorthEntry(date, amounts){
    const entry = {date};
    NET_WORTH_CATEGORIES.forEach(cat => { entry[cat.id] = amounts[cat.id] || 0; });
    entry.debt = amounts.debt || 0;
    entry.value = NET_WORTH_CATEGORIES.reduce((sum, cat) => sum + entry[cat.id], 0) - entry.debt;
    entry.liquid = NET_WORTH_CATEGORIES.reduce((sum, cat) => cat.liquid ? sum + entry[cat.id] : sum, 0);
    return entry;
}

/**
 * Indlæser historik fra en CSV-fil (vores eget format eller genexporteret fra
 * Numbers/Excel). Datoer i danske formater forstås; rækker uden gyldig dato
 * springes over. Erstatter importen eksisterende datoer, spørges der først.
 * @param {Event} event change-eventet fra <input type="file">
 */
function importNetWorthCSV(event){
    const file = event.target.files[0];
    if(!file) return;
    event.target.value = '';
    const reader = new FileReader();
    reader.onload = async function(e){
        let entries, skipped = 0;
        try{
            const rows = parseCSV(e.target.result);
            const headerIndex = findHeaderRowIndex(rows);
            if(headerIndex === -1){
                await infoDialog({title:'Forkert filformat', message:'Filen mangler en "Dato"-kolonne. Brug en CSV-fil, der er downloadet fra formuehistorikken her på siden.'});
                return;
            }
            const headers = rows[headerIndex];
            const col = name => headers.indexOf(name);
            entries = [];
            rows.slice(headerIndex + 1).forEach(row => {
                const date = normalizeDate(row[col('Dato')]);
                if(!date){ skipped++; return; }
                const entry = buildNetWorthEntry(date, {
                    netCatKontanter: parseDanishAmount(row[col('Kontanter')]),
                    netCatAktier: parseDanishAmount(row[col('Aktier')]),
                    netCatPension: parseDanishAmount(row[col('Pension')]),
                    netCatFrivaerdi: parseDanishAmount(row[col('Friværdi')]),
                    netCatAndet: parseDanishAmount(row[col('Andet')]),
                    debt: parseDanishAmount(row[col('Gæld')])
                });
                // Filens egne totaler bruges, hvis de findes, så en import ikke ændrer gamle tal.
                if(col('Likvid') >= 0) entry.liquid = parseDanishAmount(row[col('Likvid')]);
                if(col('Nettoformue') >= 0) entry.value = parseDanishAmount(row[col('Nettoformue')]);
                const note = col('Note') >= 0 ? cleanNote(row[col('Note')]) : '';
                if(note) entry.note = note;
                entries.push(entry);
            });
        } catch(err){
            await infoDialog({title:'Filen kunne ikke læses', message:'Tjek at det er en CSV-fil, der er downloadet fra formuehistorikken her på siden.'});
            return;
        }
        if(!entries.length){
            await infoDialog({title:'Ingen datapunkter fundet', message:'Filen indeholder ingen rækker med en gyldig dato. Intet er ændret.'});
            return;
        }
        const {history, replacedDates, addedCount} = mergeByDate(readNetWorthHistory(), entries);
        if(replacedDates.length && !(await confirmImportOverwrite(replacedDates, entries.length))) return;
        writeNetWorthHistory(history);
        renderNetWorthHistory();
        notify(importSummary(addedCount, replacedDates.length, skipped));
    };
    reader.readAsText(file, 'UTF-8');
}

/**
 * Gemmer felternes værdier som et datapunkt for den valgte dato (i dag
 * som standard). Findes der allerede et punkt på datoen, vises hvad der ændres,
 * før det erstattes.
 */
async function saveNetWorthSnapshot(){
    const date = document.getElementById('snapshotDate').value || todayIso();
    const amounts = {debt: parseFloat(document.getElementById('netDebt').value) || 0};
    NET_WORTH_CATEGORIES.forEach(cat => { amounts[cat.id] = parseFloat(document.getElementById(cat.id).value) || 0; });
    const entry = buildNetWorthEntry(date, amounts);

    const {history, replaced} = upsertByDate(readNetWorthHistory(), entry);
    if(replaced?.note) entry.note = replaced.note;     // noten fra månedsstatus bliver
    if(replaced){
        const changes = changedFields(replaced, entry, NET_WORTH_FIELDS);
        if(!changes.length){ notify(`Ingen ændringer – formuen for ${formatDanishDate(date)} var allerede gemt med de samme tal.`); return; }
        if(!(await confirmOverwrite(date, [{title:'Formue', changes}]))) return;
    }
    writeNetWorthHistory(history);
    renderNetWorthHistory();
    notify(replaced ? `Formuen for ${formatDanishDate(date)} er opdateret.` : `Formuen er gemt for ${formatDanishDate(date)}.`);
}

/**
 * Sletter ét datapunkt efter bekræftelse - med fortryd.
 * @param {string} date ISO-dato, fx '2026-09-21'
 */
async function deleteNetWorthEntry(date){
    const history = readNetWorthHistory();
    const removed = history.find(h => h.date === date);
    if(!removed) return;
    const ok = await confirmDialog({
        title:'Slet datapunktet?',
        message:`Formuen for ${formatDanishDate(date)} (nettoformue ${DK.format(removed.value)} kr.) slettes fra historikken.`,
        confirmLabel:'Slet', danger:true
    });
    if(!ok) return;
    writeNetWorthHistory(history.filter(h => h.date !== date));
    renderNetWorthHistory();
    notify(`Datapunktet for ${formatDanishDate(date)} er slettet.`, {actionLabel:'Fortryd', onAction: () => {
        writeNetWorthHistory(upsertByDate(readNetWorthHistory(), removed).history);
        renderNetWorthHistory();
    }});
}

/**
 * En lille kurve over de seneste 12 måneder i hvert af Formues fire nøgletal (aktiver, likvid
 * formue, gæld og nettoformue). Den står i kortets overskriftslinje, så kortene ikke bliver højere.
 * @param {Object[]} history formuehistorikken, sorteret efter dato
 */
function renderFormueSparks(history){
    const from = history.length ? addMonthsIso(history.at(-1).date, -12) : '';
    const year = history.filter(h => h.date >= from);
    const assets = h => ['netCatKontanter', 'netCatAktier', 'netCatPension', 'netCatFrivaerdi', 'netCatAndet'].reduce((sum, k) => sum + (h[k] || 0), 0) || (h.value || 0) + (h.debt || 0);
    [['netAssetsTotal', assets], ['netLiquidTotal', h => h.liquid ?? 0], ['netDebtTotal', h => h.debt || 0, true], ['netWorthTotal', h => h.value || 0]]
        .forEach(([id, valueOf, inverse]) => {
            const stat = document.getElementById(id)?.closest('.stat');
            if(!stat) return;
            let spark = stat.querySelector('.stat-spark');
            if(!spark){
                spark = el('span', {className: 'stat-spark', attrs: {title: 'De seneste 12 måneder'}});
                (stat.querySelector('.label-row') || stat.querySelector('.label')).append(spark);
            }
            spark.innerHTML = sparkline(year.map(valueOf), !!inverse);
        });
}

/**
 * Retter ét datapunkt i formuehistorikken (se editHistoryEntry i ui.js).
 * @param {string} date ISO-dato
 */
function editNetWorthEntry(date){
    editHistoryEntry({
        date, title:'Formue', read: readNetWorthHistory, write: writeNetWorthHistory, render: renderNetWorthHistory,
        inputs: NET_WORTH_CATEGORIES.map(c => [c.id, c.label + ' (kr.)']).concat([['debt', 'Gæld (kr.)']]),
        build: buildNetWorthEntry, fields: NET_WORTH_FIELDS, withNote: true
    });
}

/** Slår prognosen i grafen til eller fra. */
function toggleForecast(){
    const on = localStorage.getItem('showForecast') !== '0';
    localStorage.setItem('showForecast', on ? '0' : '1');
    renderNetWorthHistory();
}

/**
 * Sletter hele formuehistorikken efter bekræftelse - med fortryd.
 */
async function clearNetWorthHistory(){
    const history = readNetWorthHistory();
    if(!history.length){ notify('Der er ingen formuehistorik at slette.'); return; }
    const ok = await confirmDialog({
        title:'Slet hele formuehistorikken?',
        message:`Alle ${history.length} gemte datapunkter slettes.`,
        confirmLabel:'Slet historikken', danger:true
    });
    if(!ok) return;
    localStorage.removeItem('netWorthHistory');
    renderNetWorthHistory();
    notify('Formuehistorikken er slettet.', {actionLabel:'Fortryd', onAction: () => {
        writeNetWorthHistory(history);
        renderNetWorthHistory();
    }});
}

/**
 * Læser historikken fra localStorage og opdaterer historik-grafen, tabellen,
 * sammensætningen samt rekord og milepæle.
 */
function renderNetWorthHistory(){
    const history = readNetWorthHistory();
    // Tidsakse (x = tidspunkt), så månederne står i rigtig afstand - også prognosen to år frem.
    const t = iso => Date.parse(iso + 'T00:00:00');
    // Prognosen kan slås fra med knappen over grafen; valget huskes.
    const forecastOn = localStorage.getItem('showForecast') !== '0';
    document.getElementById('forecastToggle').setAttribute('aria-pressed', String(forecastOn));
    document.getElementById('forecastToggle').hidden = !projectTrend(history, 'value', 24);
    const projection = forecastOn ? projectTrend(history, 'value', 24) : null;
    // Prikker kun ved få punkter (højst 12): flere prikker, eller prikker på en telefon,
    // gør linjen urolig. Et enkelt punkt vises altid, og peger/trykker man
    // på linjen, vises punktet stadig.
    const pointRadius = ctx => {
        const n = ctx.dataset.data.length;
        return n > 1 && (ctx.chart.width < 500 || n > 12) ? 0 : 4;
    };
    // Et punkt med en note (fra månedsstatus) er en lille ruder, der altid vises - også på telefonen.
    const hasNote = ctx => !!ctx.raw?.note;
    const notePoint = (normal, noted) => ctx => hasNote(ctx) ? noted(ctx) : normal(ctx);
    const chartData = {
        datasets:[
            {
                label:'Nettoformue',
                data: history.map(h => ({x: t(h.date), y: h.value, note: h.note || ''})),
                borderColor:CHART_COLOR('--akt'),
                backgroundColor:CHART_COLOR('--akt'),
                themeVar:'--akt',
                tension:0.15,
                pointRadius: notePoint(pointRadius, () => 6),
                pointHoverRadius: notePoint(() => 4, () => 7),
                pointStyle: notePoint(() => 'circle', () => 'rectRot'),
                pointBackgroundColor: notePoint(() => getCSSVar('--akt'), () => getCSSVar('--text')),
                pointBorderColor: notePoint(() => getCSSVar('--akt'), () => getCSSVar('--panel')),
                pointBorderWidth: notePoint(() => 1, () => 1.5),
                pointHitRadius:8,
                borderWidth:2.5
            },
            {
                label:'Likvid formue',
                data: history.map(h => ({x: t(h.date), y: h.liquid ?? null})),
                borderColor:CHART_COLOR('--ask'),
                backgroundColor:CHART_COLOR('--ask'),
                themeVar:'--ask',
                tension:0.15,
                pointRadius,
                pointHoverRadius:4,
                pointHitRadius:8,
                borderWidth:2,
                borderDash:[4,4]
            },
            {
                label:'Prognose (tempoet det seneste år)',
                isForecast: true,
                // Ét punkt pr. måned, så man kan pege på linjen og se prognosen for en bestemt måned.
                data: projection ? Array.from({length: 25}, (_, k) => ({x: t(addMonthsIso(projection.from.date, k)), y: projection.from.value + projection.trend * k})) : [],
                borderColor:CHART_COLOR('--akt'),
                backgroundColor:CHART_COLOR('--akt'),
                themeVar:'--akt',
                pointRadius:0,
                pointHoverRadius:4,
                pointHitRadius:10,
                borderWidth:1.5,
                borderDash:[2,5]
            }
        ]
    };

    // Aksen går fra første datapunkt til prognosens slutning - ingen tom plads før den første dato.
    const xMin = history.length ? t(history[0].date) : undefined;
    const xMax = projection ? t(projection.to.date) : history.length ? t(history.at(-1).date) : undefined;

    if(netWorthHistoryChart){
        netWorthHistoryChart.data = chartData;
        netWorthHistoryChart.options.scales.x.min = xMin;
        netWorthHistoryChart.options.scales.x.max = xMax;
        netWorthHistoryChart.update();
    } else {
        const ctx = document.getElementById('netWorthHistoryChart').getContext('2d');
        netWorthHistoryChart = new Chart(ctx, {
            type:'line',
            data:chartData,
            options:{
                responsive:true,
                maintainAspectRatio:false,
                interaction:{ mode:'nearest', axis:'x', intersect:false },
                plugins:{
                    legend:{
                        display:true,
                        position:'bottom',
                        labels:{ color:CHART_COLOR('--muted'), font:{family:getCSSVar('--font-sans'), size:11}, boxWidth:12, padding:12 }
                    },
                    tooltip:{
                        backgroundColor:CHART_COLOR('--tooltip-bg'),
                        borderColor:CHART_COLOR('--border'),
                        borderWidth:1,
                        titleColor:CHART_COLOR('--text'),
                        bodyColor:CHART_COLOR('--text'),
                        // Prognosens første punkt er det seneste datapunkt - det står allerede i tooltippen.
                        filter: item => !(item.dataset.isForecast && item.dataIndex === 0),
                        callbacks:{
                            title: items => items[0].dataset.isForecast
                                ? `Omkring ${formatMonthYear(items[0].parsed.x)}`
                                : formatDanishDate(todayIso(new Date(items[0].parsed.x))),
                            label: c => c.dataset.isForecast
                                ? `Prognose: ca. ${DK.format(Math.round(c.parsed.y / 1000) * 1000)} kr.`
                                : `${c.dataset.label}: ${DK.format(c.parsed.y)} kr.`,
                            // Noten fra månedsstatus under tallene.
                            footer: items => items.map(i => i.raw?.note).filter(Boolean).map(n => `Note: ${n}`)
                        }
                    }
                },
                scales:{
                    x:{ type:'linear', min: xMin, max: xMax, grid:{display:false},
                        ticks:{color:CHART_COLOR('--muted'), font:{family:getCSSVar('--font-mono'), size:11}, maxTicksLimit:7, callback: v => formatMonthYear(v)} },
                    y:{ grid:{color:CHART_COLOR('--chart-grid')}, ticks:{color:CHART_COLOR('--muted'), font:{family:getCSSVar('--font-mono'), size:11}, callback: v => DK.format(v)} }
                }
            }
        });
    }

    renderFormueSparks(history);
    renderYearSummary('nwYearBody', yearSummary(history, h => h.value), false, 'Gem datoer over mindst to måneder for at se udviklingen år for år.');

    // Ændringen siden forrige datapunkt beregnes her hver gang - den gemmes ikke (se periodChanges i calc.js).
    const changes = periodChanges(history, h => h.value);
    const changeByDate = new Map(changes.map(c => [c.to, c]));
    renderBestPeriods('nwBestPeriods', bestPeriods(changes), 'Gem mindst to datoer, hvor formuen stiger, for at se dine bedste perioder.');

    const historyTableBody = document.getElementById('netWorthHistoryTableBody');
    const shared = sharedMonthsOf(history.map(h => h.date));
    historyTableBody.innerHTML = history.map(h => `<tr>
            <td data-csv="${h.date}">${tableDateHtml(h.date, shared)}</td>
            <td>${DK.format(h.netCatKontanter || 0)} kr.</td>
            <td>${DK.format(h.netCatAktier || 0)} kr.</td>
            <td>${DK.format(h.netCatPension || 0)} kr.</td>
            <td>${DK.format(h.netCatFrivaerdi || 0)} kr.</td>
            <td>${DK.format(h.netCatAndet || 0)} kr.</td>
            <td>${DK.format(h.debt || 0)} kr.</td>
            <td>${DK.format(h.liquid ?? 0)} kr.</td>
            <td>${DK.format(h.value)} kr.</td>
            ${changeCellHtml(changeByDate.get(h.date))}
            <td class="note-cell">${escapeHtml(h.note || '')}</td>
            <td><div class="row-actions">
                <button class="btn btn-secondary btn-sm" aria-label="Ret datapunktet for ${formatDanishDate(h.date)}" onclick="editNetWorthEntry('${h.date}')">Ret</button>
                <button class="btn btn-secondary btn-sm" aria-label="Slet datapunktet for ${formatDanishDate(h.date)}" onclick="deleteNetWorthEntry('${h.date}')">Slet</button>
            </div></td>
        </tr>`).join('');

    const netWorthHasHistory = history.length > 0;
    document.getElementById('netWorthHistoryChartEmpty').style.display = netWorthHasHistory ? 'none' : 'flex';
    document.getElementById('netWorthCompositionChartEmpty').style.display = netWorthHasHistory ? 'none' : 'flex';

    renderNetWorthComposition(history);
    // Uden data skjules akserne - ellers viser tidsaksen "jan. 1970" og søjlerne en række 1-taller.
    // Teksten "Ingen data endnu" står i stedet.
    [netWorthHistoryChart, netWorthCompositionChart].forEach(c => {
        if(!c) return;
        c.options.scales.x.display = c.options.scales.y.display = history.length > 0;
        c.update('none');
    });
    // Nøgletal, mål osv. kan bygge på det seneste datapunkt, så de genberegnes også.
    updateNetWorth();
    if(typeof checkMonthlyReminder === 'function') checkMonthlyReminder();
}

let netWorthCompositionChart = null;

/**
 * Stablet arealgraf over aktivtyper og gæld pr. datapunkt.
 * @param {object[]} history datapunkterne, sorteret efter dato
 */
function renderNetWorthComposition(history){
    const labels = history.map(h => formatDanishDate(h.date));
    const datasets = [
        {label:'Kontanter', data: history.map(h => h.netCatKontanter || 0), backgroundColor:CHART_COLOR('--cat-kontanter'), borderColor:CHART_COLOR('--cat-kontanter'), themeVar:'--cat-kontanter', fill:true, stack:'formue', pointRadius:0, tension:0.1},
        {label:'Aktier', data: history.map(h => h.netCatAktier || 0), backgroundColor:CHART_COLOR('--cat-aktier'), borderColor:CHART_COLOR('--cat-aktier'), themeVar:'--cat-aktier', fill:true, stack:'formue', pointRadius:0, tension:0.1},
        {label:'Pension', data: history.map(h => h.netCatPension || 0), backgroundColor:CHART_COLOR('--cat-pension'), borderColor:CHART_COLOR('--cat-pension'), themeVar:'--cat-pension', fill:true, stack:'formue', pointRadius:0, tension:0.1},
        {label:'Friværdi', data: history.map(h => h.netCatFrivaerdi || 0), backgroundColor:CHART_COLOR('--cat-frivaerdi'), borderColor:CHART_COLOR('--cat-frivaerdi'), themeVar:'--cat-frivaerdi', fill:true, stack:'formue', pointRadius:0, tension:0.1},
        {label:'Andet', data: history.map(h => h.netCatAndet || 0), backgroundColor:CHART_COLOR('--cat-andet'), borderColor:CHART_COLOR('--cat-andet'), themeVar:'--cat-andet', fill:true, stack:'formue', pointRadius:0, tension:0.1},
        {label:'Gæld', data: history.map(h => -(h.debt || 0)), backgroundColor:CHART_COLOR('--cat-gaeld'), borderColor:CHART_COLOR('--cat-gaeld'), themeVar:'--cat-gaeld', fill:true, stack:'formue', pointRadius:0, tension:0.1}
    ];

    if(netWorthCompositionChart){
        netWorthCompositionChart.data = {labels, datasets};
        netWorthCompositionChart.update();
    } else {
        const ctx = document.getElementById('netWorthCompositionChart').getContext('2d');
        netWorthCompositionChart = new Chart(ctx, {
            type:'line',
            data:{labels, datasets},
            options:{
                responsive:true,
                maintainAspectRatio:false,
                // Hele sammensætningen for den dato, musen er over - ikke kun det
                // nærmeste punkt, som er usynligt og svært at ramme.
                interaction:{mode:'index', intersect:false},
                elements:{point:{hoverRadius:4}},
                plugins:{
                    legend:{display:false},
                    tooltip:{
                        backgroundColor:CHART_COLOR('--tooltip-bg'), borderColor:CHART_COLOR('--border'), borderWidth:1,
                        titleColor:CHART_COLOR('--text'), bodyColor:CHART_COLOR('--text'), footerColor:CHART_COLOR('--text'),
                        itemSort: (a, b) => b.datasetIndex === 5 ? -1 : a.datasetIndex === 5 ? 1 : b.raw - a.raw,
                        // Kun kategorier med et beløb; tomme kategorier (0 kr.) udelades.
                        filter: item => Number(item.raw) !== 0,
                        callbacks:{
                            label: c => {
                                if(c.dataset.label === 'Gæld') return `Gæld: −${DK.format(-c.raw)} kr.`;
                                const assets = c.chart.data.datasets.slice(0, 5).reduce((s, ds) => s + (ds.data[c.dataIndex] || 0), 0);
                                const share = assets > 0 ? Math.round(c.raw / assets * 100) : 0;
                                return `${c.dataset.label}: ${DK.format(c.raw)} kr. (${share} %)`;
                            },
                            footer: items => {
                                if(!items.length) return '';
                                const i = items[0].dataIndex;
                                const net = items[0].chart.data.datasets.reduce((s, ds) => s + (ds.data[i] || 0), 0);
                                return `Nettoformue: ${DK.format(net)} kr.`;
                            }
                        }
                    }
                },
                scales:{
                    x:{ grid:{display:false}, ticks:{color:CHART_COLOR('--muted'), font:{family:getCSSVar('--font-mono'), size:11}} },
                    y:{
                        stacked:true,
                        grid:{color:CHART_COLOR('--chart-grid')},
                        ticks:{color:CHART_COLOR('--muted'), font:{family:getCSSVar('--font-mono'), size:11}, callback: v => DK.format(v)}
                    }
                }
            }
        });
    }
}

/**
 * Højeste nettoformue og likvide formue nogensinde, samt fremdrift mod hver
 * milepæl i MILESTONES med dato for hvornår den blev nået.
 */
function renderRecordAndMilestones(){
    const history = readNetWorthHistory();
    const sortedByDate = history.slice().sort((a,b) => a.date.localeCompare(b.date));
    const latestEntry = sortedByDate.length > 0 ? sortedByDate[sortedByDate.length-1] : null;
    const liveNetWorth = latestEntry ? latestEntry.value : computeLiveNetWorth();

    if(history.length > 0){
        const record = history.reduce((best, h) => h.value > best.value ? h : best, history[0]);
        document.getElementById('recordValue').textContent = DK.format(record.value) + ' kr.';
        document.getElementById('recordDate').textContent = 'opnået ' + record.date;

        const historyWithLiquid = history.filter(h => h.liquid !== undefined && h.liquid !== null);
        if(historyWithLiquid.length > 0){
            const liquidRecord = historyWithLiquid.reduce((best, h) => h.liquid > best.liquid ? h : best, historyWithLiquid[0]);
            document.getElementById('recordLiquidValue').textContent = DK.format(liquidRecord.liquid) + ' kr.';
            document.getElementById('recordLiquidDate').textContent = 'opnået ' + liquidRecord.date;
        } else {
            document.getElementById('recordLiquidValue').textContent = '–';
            document.getElementById('recordLiquidDate').textContent = '';
        }
    } else {
        document.getElementById('recordValue').textContent = '–';
        document.getElementById('recordDate').textContent = 'Gem en månedsstatus for at starte din rekord';
        document.getElementById('recordLiquidValue').textContent = '–';
        document.getElementById('recordLiquidDate').textContent = '';
    }

    const sortedHistory = history.slice().sort((a,b) => a.date.localeCompare(b.date));
    const container = document.getElementById('milestonesContainer');
    container.innerHTML = MILESTONES.map(milestone => {
        const achievedEntry = sortedHistory.find(h => h.value >= milestone);
        const reached = liveNetWorth >= milestone;
        const pct = Math.max(0, Math.min(100, (liveNetWorth / milestone) * 100));
        const statusText = achievedEntry
            ? ('Opnået ' + achievedEntry.date)
            : (reached ? 'Nået – gem for at registrere datoen' : pct.toFixed(0) + '%');

        return `<div class="milestone-row">
                <div class="milestone-label">
                    <span>${DK.format(milestone)} kr.</span>
                    <span class="${achievedEntry ? 'achieved' : ''}">${statusText}</span>
                </div>
                <div class="progress-track">
                    <div class="progress-fill" style="width:${pct}%;"></div>
                </div>
            </div>`;
    }).join('');
}

document.getElementById('snapshotDate').value = todayIso();
renderNetWorthHistory();