/**
 * @file DOM-hjælpere, der deles af alle værktøjer: talformatering, opslag af
 * CSS-variabler til graferne, kobling af skyder og talfelt, CSV-download, og om
 * siden kører som app eller i Safari på iPhone.
 * Selve beregningerne ligger i calc.js.
 */

const DK = new Intl.NumberFormat('da-DK', {maximumFractionDigits:0});
// Med op til to decimaler, fx "= 12,5" under et regnestykke, der giver kroner og øre.
const DK2 = new Intl.NumberFormat('da-DK', {maximumFractionDigits:2});

// Aksetekster står altid vandret; er der ikke plads, springes nogle over. Skrå tekst
// tager meget af højden fra små grafer på telefonen.
Chart.defaults.scale.ticks.maxRotation = 0;

/** @returns {boolean} true, når siden kører som installeret app (fra hjemmeskærmen). */
function isInstalledApp(){
    return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}

/** @returns {boolean} true på iPhone og iPad, hvor appen installeres via Del > Føj til hjemmeskærm. */
function isIOS(){
    return isIOSDevice(navigator);
}

/**
 * @returns {boolean} true i Safari i en fane på iPhone og iPad, hvor Safari kan slette sidens data
 * efter 7 dage uden brug (se isIOSSafariTab i calc.js). Aldrig i appen på hjemmeskærmen.
 */
function isSafariTab(){
    return isIOSSafariTab({userAgent: navigator.userAgent, platform: navigator.platform, maxTouchPoints: navigator.maxTouchPoints, standalone: isInstalledApp()});
}

/**
 * Læser en CSS custom property fra :root, fx '--akt' eller '--font-mono'.
 * @param {string} name variabelnavnet inkl. de to bindestreger
 * @returns {string} værdien som tekst, uden omgivende mellemrum
 */
function getCSSVar(name){
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/**
 * Farve til Chart.js hentet fra en CSS-variabel, så graferne følger temaet.
 * Samme som getCSSVar - navnet gør bare hensigten tydelig i grafopsætningerne.
 * @param {string} name fx '--ask'
 * @returns {string} en hex-farve
 */
function CHART_COLOR(name){
    return getCSSVar(name);
}

// Marker automatisk hele indholdet af et talfelt, når man klikker i det,
// så man kan skrive direkte i stedet for først at skulle slette et "0".
// 'true' til sidst (capture-fasen) er nødvendigt, fordi 'focus' ikke bobler
// op igennem DOM'et som de fleste andre events.
document.addEventListener('focus', function(e){
    if(e.target.matches && e.target.matches('input[data-number]')){
        e.target.select();
    }
}, true);

/**
 * Fælles Chart.js-opsætning for linjegrafer: temafarver, mono-akser med kr.-tal,
 * og en tooltip der viser alle serier for samme x-værdi.
 * @param {(c: object) => string} tooltipLabelFn formaterer én tooltip-linje
 * @returns {object} options-objekt til `new Chart`
 */
function lineChartOptions(tooltipLabelFn){
    return {
        responsive:true,
        maintainAspectRatio:false,
        animation:{duration:250},
        interaction:{mode:'index', intersect:false},
        plugins:{
            legend:{display:false},
            tooltip:{
                backgroundColor:CHART_COLOR('--tooltip-bg'),
                borderColor:CHART_COLOR('--border'),
                borderWidth:1,
                titleColor:CHART_COLOR('--text'),
                bodyColor:CHART_COLOR('--text'),
                callbacks:{ label: tooltipLabelFn }
            }
        },
        scales:{
            x:{ grid:{display:false}, ticks:{color:CHART_COLOR('--muted'), font:{family:getCSSVar('--font-mono'), size:11}} },
            y:{ grid:{color:CHART_COLOR('--chart-grid')}, ticks:{color:CHART_COLOR('--muted'), font:{family:getCSSVar('--font-mono'), size:11}, callback: v => DK.format(v)} }
        }
    };
}

/**
 * Binder en <input type="range"> og en <input type="number"> sammen. Talfeltet er
 * sandheden: det er dét, beregningerne læser fra, så et indtastet beløb bruges
 * præcist som skrevet. Skyderen følger bare med visuelt og bliver derfor klemt
 * ind i sit eget min/max/step uden at det påvirker tallet.
 * @param {string} sliderId id på range-inputtet
 * @param {string} numberId id på number-inputtet
 * @param {() => void} onChange kaldes efter begge slags input
 */
function bindSliderAndNumber(sliderId, numberId, onChange){
    const slider = document.getElementById(sliderId);
    const number = document.getElementById(numberId);

    slider.addEventListener('input', () => {
        number.value = slider.value;
        onChange();
    });

    number.addEventListener('input', () => {
        const v = parseFloat(number.value);
        if(isNaN(v)) return;
        slider.value = v;
        onChange();
    });

    // Efterlades feltet tomt, sættes det tilbage til skyderens værdi, så
    // beregningerne aldrig står med et tomt felt.
    number.addEventListener('change', () => {
        if(isNaN(parseFloat(number.value))){
            number.value = slider.value;
            onChange();
        }
    });
}

/**
 * En lille kurve (inline SVG) over værdierne, farvet efter om udviklingen er god. Bruges i
 * Månedsoverbliks tabel og i Formues nøgletal.
 * @param {number[]} values
 * @param {boolean} [inverse] en stigning er dårlig (gæld)
 * @returns {string} SVG-markup, eller '' med under to værdier
 */
function sparkline(values, inverse = false){
    if(values.length < 2) return '';
    const w = 64, h = 18, min = Math.min(...values), max = Math.max(...values), range = max - min || 1;
    const pts = values.map((v, i) => `${(i / (values.length - 1) * w).toFixed(1)},${(h - 2 - (v - min) / range * (h - 4)).toFixed(1)}`).join(' ');
    const good = (values.at(-1) - values[0]) * (inverse ? -1 : 1);
    return `<svg class="spark ${good > 0 ? 'is-up' : good < 0 ? 'is-down' : ''}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline points="${pts}"/></svg>`;
}

/**
 * Gør tekst, som brugeren selv har skrevet (fx en note), sikker at sætte ind i HTML.
 * @param {string} text
 * @returns {string}
 */
function escapeHtml(text){
    return String(text ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
}

/**
 * Downloader en HTML-tabel som CSV i dansk Excel-venligt format: semikolon som
 * separator, alle felter i anførselstegn, og en BOM så æøå vises rigtigt.
 * @param {string} tbodyId id på tabellens <tbody>; overskrifterne tages fra <thead>
 * @param {string} filename fx 'formuehistorik.csv'
 */
function downloadTableAsCSV(tbodyId, filename){
    const tbody = document.getElementById(tbodyId);
    const table = tbody.closest('table');
    const allHeaders = Array.from(table.querySelectorAll('thead th')).map(th => th.textContent.trim());
    // Kolonner uden overskrift (Ret/Slet-knapperne) kommer ikke med.
    const keep = allHeaders.map((h, i) => h ? i : -1).filter(i => i >= 0);
    const headers = keep.map(i => allHeaders[i]);
    const rows = Array.from(tbody.querySelectorAll('tr')).map(tr => {
        // Celler kan gemme en maskinlæsbar værdi (fx ISO-datoen) i data-csv, så
        // eksporten kan læses ind igen, selvom tabellen viser "30. sep. 2026".
        const cells = Array.from(tr.querySelectorAll('td'));
        return keep.map(i => cells[i] ? (cells[i].dataset.csv ?? cells[i].textContent).trim() : '');
    });

    downloadCSV([headers, ...rows], filename);
}

/**
 * Downloader rækker som CSV i dansk Excel-venligt format: semikolon som
 * separator, alle felter i anførselstegn, og en BOM så æøå vises rigtigt.
 * @param {string[][]} rows første række er overskrifterne
 * @param {string} filename
 */
function downloadCSV(rows, filename){
    // Semikolon som separator (ikke komma), fordi danske Excel-opsætninger som
    // udgangspunkt forventer det - komma bruges jo allerede som decimaltegn i vores tal.
    const csvLines = rows.map(row =>
        row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(';')
    );
    // \uFEFF (byte-order-mark) forrest hjælper Excel med at genkende dansk tegnsæt (æøå) korrekt.
    const csvContent = '\uFEFF' + csvLines.join('\r\n');

    const blob = new Blob([csvContent], {type:'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}


/**
 * Tallet i et inputfelt; tomt eller ugyldigt giver `fallback`.
 * @param {string} id
 * @param {number} [fallback]
 * @returns {number}
 */
function readNumber(id, fallback = 0){
    const v = parseFloat(document.getElementById(id).value);
    return isNaN(v) ? fallback : v;
}

/**
 * Et procentfelt som decimaltal: "4,5" i feltet giver 0.045.
 * @param {string} id
 * @returns {number}
 */
function readPercent(id){
    return readNumber(id) / 100;
}

/**
 * @param {number} fraction fx 0.0457
 * @param {number} [digits]
 * @returns {string} fx "4,6 %"
 */
function formatPct(fraction, digits = 1){
    return (fraction * 100).toFixed(digits).replace('.', ',') + ' %';
}

/**
 * @param {number} months
 * @returns {string} fx "3 år og 4 mdr.", "2 år" eller "7 mdr."
 */
function formatDuration(months){
    const y = Math.floor(months / 12), m = months % 12;
    const mdr = `${m} ${m === 1 ? 'md.' : 'mdr.'}`;
    if(!y) return mdr;
    return m ? `${y} år og ${mdr}` : `${y} år`;
}

/**
 * @param {number} months måneder fra i dag
 * @returns {string} fx "sep. 2029"
 */
function monthsFromNow(months){
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() + months);
    return d.toLocaleDateString('da-DK', {month:'short', year:'numeric'});
}

/**
 * En sats som tal uden %-tegn i dansk format: 0.27 -> "27", 0.153 -> "15,3".
 * @param {number} fraction
 * @returns {string}
 */
function pctNumber(fraction){
    return (Math.round(fraction * 10000) / 100).toLocaleString('da-DK', {maximumFractionDigits:2});
}

// Året, siden blev åbnet i. Normalt det samme som TAX_YEAR (året for satserne i calc.js);
// Skattegrænsen gemmer årets tal under det, så et nyt år starter tomt.
const PAGE_YEAR = new Date().getFullYear();

// Tekster på siden, der gentager årets satser, hentes fra blokken øverst i calc.js.
// Elementet skriver kun selve tallet; "kr." og "%" står i HTML'en.
const RULE_TEXT = {
    TAX_YEAR: () => String(TAX_YEAR),
    THIS_YEAR: () => String(PAGE_YEAR),
    ASK_DEPOSIT_LIMIT: () => DK.format(ASK_DEPOSIT_LIMIT),
    CAPITAL_INCOME_LIMIT: () => DK.format(CAPITAL_INCOME_LIMIT),
    TAX_LIMIT_27: () => DK.format(TAX_LIMIT_27),
    AKT_TAX_LOW: () => pctNumber(AKT_TAX_LOW),
    AKT_TAX_HIGH: () => pctNumber(AKT_TAX_HIGH),
    ASK_TAX: () => pctNumber(ASK_TAX),
    EXAMPLE_TAX_HIGH: () => DK.format(TAX_LIMIT_27 * AKT_TAX_HIGH),
    EXAMPLE_TAX_LOW: () => DK.format(TAX_LIMIT_27 * AKT_TAX_LOW),
    EXAMPLE_TAX_SAVING: () => DK.format(TAX_LIMIT_27 * (AKT_TAX_HIGH - AKT_TAX_LOW)),
    PAL_SKAT: () => pctNumber(PAL_SKAT),
    RATEPENSION_LIMIT: () => DK.format(PENSION_LIMITS.ratepension),
    ALDERSOPSPARING_LIMIT: () => DK.format(PENSION_LIMITS.aldersopsparing),
    ALDERSOPSPARING_NEAR_LIMIT: () => DK.format(PENSION_LIMITS.aldersopsparingNearPension),
    BOERNE_YEAR: () => DK.format(BOERNEOPSPARING.perYear),
    BOERNE_TOTAL: () => DK.format(BOERNEOPSPARING.total),
    SKOEDE_FAST: () => DK.format(TINGLYSNING.skoedeFast),
    SKOEDE_PCT: () => pctNumber(TINGLYSNING.skoedePct),
    PANT_FAST: () => DK.format(TINGLYSNING.pantFast),
    PANT_PCT: () => pctNumber(TINGLYSNING.pantPct),
    MIN_UDBETALING: () => pctNumber(MIN_UDBETALING),
    MAX_REALKREDIT: () => pctNumber(MAX_REALKREDIT),
    HIGH_DEBT_FACTOR: () => String(HIGH_DEBT_FACTOR).replace('.', ','),
    HIGH_LTV: () => pctNumber(HIGH_LTV),
    RENTEFRADRAG_LOW: () => pctNumber(RENTEFRADRAG.lowRate),
    RENTEFRADRAG_HIGH: () => pctNumber(RENTEFRADRAG.highRate),
    RENTEFRADRAG_THRESHOLD: () => DK.format(RENTEFRADRAG.thresholdPerAdult)
};

/**
 * Udfylder alle [data-rule]-elementer med årets tal.
 * @param {ParentNode} [root] fx en dialog; udeladt = hele siden
 */
function fillRuleText(root = document){
    root.querySelectorAll('[data-rule]').forEach(node => {
        const format = RULE_TEXT[node.dataset.rule];
        if(format) node.textContent = format();
    });
}
fillRuleText();

// Graferne kan blive tegnet, før skrifttyperne (fonts/) er hentet. Så tegnes de igen, når
// skrifttyperne er klar, så aksetekster og tal står med den rigtige skrift.
document.fonts?.ready.then(() => Object.values(Chart.instances).forEach(chart => chart.update('none')));
