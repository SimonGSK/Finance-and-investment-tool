/**
 * @file Ren beregningslogik uden nogen afhængighed af DOM'et. Filen indlæses som et
 * almindeligt script i browseren (og definerer derfor sine funktioner globalt),
 * og kan samtidig require()'es fra Node, så tests/ kan afprøve tallene direkte.
 */

// ==== Satser og grænser pr. skatteår ====
// Alle årlige tal samlet ét sted, ét sæt pr. år. Appen vælger selv året ud fra dagens
// dato, så tallene skifter den 1. januar uden en ny udgivelse. Teksterne på siden (fx
// "ASK-grænsen er 174.200 kr.") hentes også herfra via data-rule. Et nyt år er en ny
// række i TAX_RULES (og en linje i testen 'satser pr. år' i tests/calc.test.js).
//
// - askDepositLimit: indskudsloft på aktiesparekontoen.
// - taxLimit27: grænsen for aktieindkomst; 27 % op til, 42 % over (det dobbelte for gifte).
// - capitalIncomeLimit: ETF'er og fonde, der ikke står på positivlisten, beskattes som
//   kapitalindkomst: ca. 37 % (kommune- og bundskat), op til ca. 42 % for positiv
//   nettokapitalindkomst over denne grænse (det dobbelte for ægtepar), hvis den samlede
//   indkomst giver mellemskat.
// - tinglysning: skøde fast + % af prisen, pant fast + % af lånets hovedstol.
// - rentefradrag: ca. 33 % af renteudgifter op til grænsen for negativ kapitalindkomst
//   pr. voksen, ca. 25 % derover.
// - palSkat: pensionsafkastskat af afkast på pensionsordninger.
// - pensionLimits: højeste årlige indbetaling; aldersopsparingNearPension gælder, når der
//   er 7 år eller mindre til folkepensionsalderen.
// - boerneopsparing: højst så meget om året og i alt pr. barn. Afkastet er skattefrit.
const TAX_RULES = {
    // Kilder: skat.dk og Skatteministeriets satser og beløbsgrænser (personskatteloven,
    // pensionsbeskatningsloven, aktiesparekontoloven, tinglysningsafgiftsloven).
    2026: {
        askDepositLimit: 174200, askTax: 0.17,
        taxLimit27: 79400, aktTaxLow: 0.27, aktTaxHigh: 0.42,
        capitalIncomeLimit: 55000,
        tinglysning: { skoedeFast: 1850, skoedePct: 0.006, pantFast: 1825, pantPct: 0.0125 },
        rentefradrag: { lowRate: 0.33, highRate: 0.25, thresholdPerAdult: 50000 },
        palSkat: 0.153,
        pensionLimits: { aldersopsparing: 9900, aldersopsparingNearPension: 64200, ratepension: 68700 },
        boerneopsparing: { perYear: 6000, total: 72000 }
    },
    // Gældende lov pr. december 2026 (Skatteministeriets satser, opdateret aug.–okt. 2026).
    // Forslagene om et højere ASK-loft og en højere grænse for aktieindkomst er ikke vedtaget
    // og er derfor ikke med; vedtages de, rettes tallene her.
    2027: {
        askDepositLimit: 179300, askTax: 0.17,
        taxLimit27: 89600, aktTaxLow: 0.27, aktTaxHigh: 0.42,
        capitalIncomeLimit: 56600,
        tinglysning: { skoedeFast: 1850, skoedePct: 0.006, pantFast: 1825, pantPct: 0.0125 },
        rentefradrag: { lowRate: 0.33, highRate: 0.25, thresholdPerAdult: 50000 },
        palSkat: 0.153,
        pensionLimits: { aldersopsparing: 10200, aldersopsparingNearPension: 66000, ratepension: 70700 },
        boerneopsparing: { perYear: 6000, total: 72000 }
    }
};

/**
 * Skatteåret, hvis tal gælder på en dato: datoens år, eller det nyeste år i TAX_RULES,
 * hvis tabellen ikke når så langt (før det første år: det første). Datoen læses i lokal
 * tid, så året skifter ved midnat nytårsnat på telefonen.
 * @param {Date} [date] udeladt = nu
 * @returns {number} fx 2027
 */
function taxYearFor(date = new Date()){
    const years = Object.keys(TAX_RULES).map(Number).sort((a, b) => a - b);
    const year = date.getFullYear();
    return years.filter(y => y <= year).pop() ?? years[0];
}

/**
 * Satserne og grænserne, der gælder på en dato.
 * @param {Date} [date] udeladt = nu
 * @returns {object} en række fra TAX_RULES
 */
function taxRulesFor(date = new Date()){
    return TAX_RULES[taxYearFor(date)];
}

// Årets tal under de navne, resten af koden bruger. De sættes, når siden indlæses; en side,
// der står åben hen over nytår, tilbyder at genindlæse (update-check.js).
const TAX_YEAR = taxYearFor();
const CURRENT_TAX_RULES = TAX_RULES[TAX_YEAR];

// Aktiesparekonto og aktiedepot.
const ASK_DEPOSIT_LIMIT = CURRENT_TAX_RULES.askDepositLimit;
const TAX_LIMIT_27 = CURRENT_TAX_RULES.taxLimit27;
const ASK_TAX = CURRENT_TAX_RULES.askTax;
const AKT_TAX_LOW = CURRENT_TAX_RULES.aktTaxLow;
const AKT_TAX_HIGH = CURRENT_TAX_RULES.aktTaxHigh;
const CAPITAL_INCOME_LIMIT = CURRENT_TAX_RULES.capitalIncomeLimit;

// Bolig.
const TINGLYSNING = CURRENT_TAX_RULES.tinglysning;
// Mindst 5 % udbetaling ved køb af ejerbolig; realkredit op til 80 % af prisen.
const MIN_UDBETALING = 0.05;
const MAX_REALKREDIT = 0.80;
// Finanstilsynet: gældsfaktor over 4 kombineret med belåningsgrad over 60 %
// betyder begrænsninger på lånetyper (fast rente eller mindst 5 års rentebinding, afdrag).
const HIGH_DEBT_FACTOR = 4;
const HIGH_LTV = 0.60;
const RENTEFRADRAG = CURRENT_TAX_RULES.rentefradrag;

// Pension og børneopsparing.
const PAL_SKAT = CURRENT_TAX_RULES.palSkat;
const PENSION_LIMITS = CURRENT_TAX_RULES.pensionLimits;
const BOERNEOPSPARING = CURRENT_TAX_RULES.boerneopsparing;

// ==== Dobbelt fradrag (ægtefælle) og den effektive 27%-grænse ====

let doubleDeductionEnabled = false;

/**
 * Slår "dobbelt fradrag" til eller fra: gifte deler grænsen for 27 %-skat, og
 * den del, ægtefællen ikke selv bruger, overføres automatisk. Ægtefællen må
 * gerne investere - bruger vedkommende ikke sin del, kan man realisere dobbelt
 * så meget gevinst om året til den lave sats.
 * @param {boolean} enabled
 */
function setDoubleDeduction(enabled){
    doubleDeductionEnabled = !!enabled;
}

/**
 * Den 27%-grænse, beregningerne aktuelt regner med.
 * @returns {number} årets grænse (fx 79.400 kr. i 2026), eller det dobbelte med dobbelt fradrag
 */
function effectiveTaxLimit(){
    return doubleDeductionEnabled ? TAX_LIMIT_27 * 2 : TAX_LIMIT_27;
}

// ==== Afkast og inflation ====

/**
 * Omregner en årlig afkastfaktor til den tilsvarende månedlige, så tolv
 * måneders vækst i træk giver præcis ét års afkast.
 * @param {number} yearlyReturn årlig afkastfaktor, fx 1.08 for 8 %
 * @returns {number} månedlig faktor, fx 1.00643 for 8 % p.a.
 */
function monthlyReturnFactor(yearlyReturn){
    return Math.pow(yearlyReturn, 1/12);
}

/**
 * Regner et fremtidigt (nominelt) beløb om til nutidens købekraft.
 * @param {number} nominalValue beløbet i fremtidige kroner
 * @param {number} year hvor mange år ude i fremtiden
 * @param {number} inflationFactor årlig inflationsfaktor, fx 1.02 for 2 %
 * @returns {number} beløbet udtrykt i dagens kroner
 */
function toRealValue(nominalValue, year, inflationFactor){
    return nominalValue / Math.pow(inflationFactor, year);
}

// ==== Aktiesparekonto vs. aktiedepot (engangsindskud) ====

/**
 * Simulerer en aktiesparekonto år for år. ASK lagerbeskattes: hvert års gevinst
 * beskattes med 17 %, uanset om der sælges.
 * @param {number} years antal år
 * @param {number} yearlyReturn årlig afkastfaktor, fx 1.08
 * @param {number} startCash startbeløb i kr.
 * @param {boolean} payTaxExternally true hvis skatten betales udefra, så kontoen
 *   selv vokser ubeskattet (skatten opgøres stadig i taxPaid)
 * @returns {{year:number, value:number, taxPaid:number}[]} ét punkt pr. år inkl. år 0
 */
function computeAskSeries(years, yearlyReturn, startCash, payTaxExternally){
    let money = startCash;
    const series = [{year:0, value:startCash, taxPaid:0}];
    for(let i=1;i<=years;i++){
        const before = money*yearlyReturn;
        const tax = (before-money)*ASK_TAX;
        money = payTaxExternally ? before : before-tax;
        series.push({year:i, value:money, taxPaid:tax});
    }
    return series;
}

/**
 * Slutværdien af et aktiedepot med engangsindskud, hvor gevinster "høstes"
 * (sælges og genkøbes op til 27%-grænsen) hvert år fra og med harvestStartYear.
 * Sidste år realiseres resten og beskattes progressivt (27 % / 42 %).
 * @param {number} years antal år
 * @param {number} yearlyReturn årlig afkastfaktor, fx 1.08
 * @param {number} startCash startbeløb i kr.
 * @param {boolean} investSavedAskTax true hvis den ASK-skat, man sparer, i stedet
 *   indskydes på depotet år for år (sammenligningsgrundlag for "betal skat udefra")
 * @param {number} harvestStartYear første år, der høstes i (years = høst aldrig)
 * @returns {number} depotets værdi efter skat i sidste år
 */
function computeAktFinalValueForStartYear(years, yearlyReturn, startCash, investSavedAskTax, harvestStartYear){
    let shareValue = startCash, costBasis = startCash, shadowAskMoney = startCash;
    const taxLimit = effectiveTaxLimit();
    for(let i=1;i<=years;i++){
        if(investSavedAskTax){
            const shadowProfit = shadowAskMoney*yearlyReturn - shadowAskMoney;
            const askTax = shadowProfit>0 ? shadowProfit*ASK_TAX : 0;
            shadowAskMoney = shadowAskMoney*yearlyReturn;
            if(askTax>0){ shareValue+=askTax; costBasis+=askTax; }
        }
        shareValue *= yearlyReturn;
        if(i<years){
            if(i>=harvestStartYear){
                const unrealized = shareValue-costBasis;
                if(unrealized>0){
                    const realize = Math.min(unrealized, taxLimit);
                    const tax = realize*AKT_TAX_LOW;
                    shareValue -= tax;
                    costBasis += (realize-tax);
                }
            }
        } else {
            const finalUnrealized = shareValue-costBasis;
            if(finalUnrealized>0){
                const tax = finalUnrealized<=taxLimit
                    ? finalUnrealized*AKT_TAX_LOW
                    : taxLimit*AKT_TAX_LOW + (finalUnrealized-taxLimit)*AKT_TAX_HIGH;
                shareValue -= tax;
            }
        }
    }
    return shareValue;
}

/**
 * Finder det høst-startår, der giver den højeste slutværdi, ved at prøve dem alle.
 * Tidlig høst sparer 42%-skat senere, men koster tabt rentes rente på den skat,
 * der betales tidligt - så det bedste år er ikke oplagt.
 * @param {number} years antal år
 * @param {number} yearlyReturn årlig afkastfaktor
 * @param {number} startCash startbeløb i kr.
 * @param {boolean} investSavedAskTax se computeAktFinalValueForStartYear
 * @returns {number} det bedste startår, 1..years
 */
function findBestHarvestStartYear(years, yearlyReturn, startCash, investSavedAskTax){
    let bestStart = years;
    let bestValue = computeAktFinalValueForStartYear(years, yearlyReturn, startCash, investSavedAskTax, bestStart);
    for(let c=years-1;c>=1;c--){
        const v = computeAktFinalValueForStartYear(years, yearlyReturn, startCash, investSavedAskTax, c);
        if(v>bestValue){ bestValue=v; bestStart=c; }
    }
    return bestStart;
}

/**
 * Simulerer et aktiedepot med engangsindskud år for år med den optimale
 * realiseringsstrategi. Skatten opdeles i 27%- og 42%-delen pr. år.
 * @param {number} years antal år
 * @param {number} yearlyReturn årlig afkastfaktor
 * @param {number} startCash startbeløb i kr.
 * @param {boolean} investSavedAskTax se computeAktFinalValueForStartYear
 * @returns {{series:{year:number, value:number, taxAt27:number, taxAt42:number}[], harvestStartYear:number}}
 */
function computeAktSeries(years, yearlyReturn, startCash, investSavedAskTax){
    const harvestStartYear = findBestHarvestStartYear(years, yearlyReturn, startCash, investSavedAskTax);
    let shareValue = startCash, costBasis = startCash, shadowAskMoney = startCash;
    const taxLimit = effectiveTaxLimit();
    const series = [{year:0, value:startCash, taxAt27:0, taxAt42:0}];
    for(let i=1;i<=years;i++){
        if(investSavedAskTax){
            const shadowProfit = shadowAskMoney*yearlyReturn - shadowAskMoney;
            const askTax = shadowProfit>0 ? shadowProfit*ASK_TAX : 0;
            shadowAskMoney = shadowAskMoney*yearlyReturn;
            if(askTax>0){ shareValue+=askTax; costBasis+=askTax; }
        }
        shareValue *= yearlyReturn;

        let taxAt27 = 0, taxAt42 = 0;

        if(i<years){
            if(i>=harvestStartYear){
                const unrealized = shareValue-costBasis;
                if(unrealized>0){
                    const realize = Math.min(unrealized, taxLimit);
                    const tax = realize*AKT_TAX_LOW;
                    shareValue -= tax;
                    costBasis += (realize-tax);
                    taxAt27 = tax;
                }
            }
        } else {
            const finalUnrealized = shareValue-costBasis;
            if(finalUnrealized>0){
                if(finalUnrealized<=taxLimit){
                    taxAt27 = finalUnrealized*AKT_TAX_LOW;
                } else {
                    taxAt27 = taxLimit*AKT_TAX_LOW;
                    taxAt42 = (finalUnrealized-taxLimit)*AKT_TAX_HIGH;
                }
                shareValue -= (taxAt27 + taxAt42);
            }
        }
        series.push({year:i, value:shareValue, taxAt27, taxAt42});
    }
    return {series, harvestStartYear};
}

// ==== Aktiedepot med månedlig indbetaling ====

/**
 * Slutværdien af et aktiedepot med startbeløb og fast månedlig indbetaling,
 * med høst fra harvestStartYear (se computeAktFinalValueForStartYear).
 * Indbetalingerne lægges til før månedens afkast tilskrives.
 * @param {number} years antal år
 * @param {number} yearlyReturn årlig afkastfaktor
 * @param {number} startCash startbeløb i kr.
 * @param {number} monthlyAmount månedlig indbetaling i kr.
 * @param {number} harvestStartYear første år, der høstes i
 * @returns {number} depotets værdi efter skat i sidste år
 */
function computeMonthlyFinalValueForStartYear(years, yearlyReturn, startCash, monthlyAmount, harvestStartYear){
    let shareValue = startCash, costBasis = startCash;
    const monthlyFactor = monthlyReturnFactor(yearlyReturn);
    const taxLimit = effectiveTaxLimit();

    for(let i=1;i<=years;i++){
        for(let m=1;m<=12;m++){
            shareValue += monthlyAmount;
            costBasis += monthlyAmount;
            shareValue *= monthlyFactor;
        }

        if(i<years){
            if(i>=harvestStartYear){
                const unrealized = shareValue-costBasis;
                if(unrealized>0){
                    const realize = Math.min(unrealized, taxLimit);
                    const tax = realize*AKT_TAX_LOW;
                    shareValue -= tax;
                    costBasis += (realize-tax);
                }
            }
        } else {
            const finalUnrealized = shareValue-costBasis;
            if(finalUnrealized>0){
                const tax = finalUnrealized<=taxLimit
                    ? finalUnrealized*AKT_TAX_LOW
                    : taxLimit*AKT_TAX_LOW + (finalUnrealized-taxLimit)*AKT_TAX_HIGH;
                shareValue -= tax;
            }
        }
    }
    return shareValue;
}

/**
 * Som findBestHarvestStartYear, men for depotet med månedlig indbetaling.
 * @param {number} years
 * @param {number} yearlyReturn
 * @param {number} startCash
 * @param {number} monthlyAmount
 * @returns {number} det bedste startår, 1..years
 */
function findBestMonthlyHarvestStartYear(years, yearlyReturn, startCash, monthlyAmount){
    let bestStart = years;
    let bestValue = computeMonthlyFinalValueForStartYear(years, yearlyReturn, startCash, monthlyAmount, bestStart);
    for(let c=years-1;c>=1;c--){
        const v = computeMonthlyFinalValueForStartYear(years, yearlyReturn, startCash, monthlyAmount, c);
        if(v>bestValue){ bestValue=v; bestStart=c; }
    }
    return bestStart;
}

/**
 * Simulerer depotet med månedlig indbetaling år for år med den optimale
 * strategi, og holder styr på hvor meget der i alt er indbetalt.
 * @param {number} years
 * @param {number} yearlyReturn
 * @param {number} startCash
 * @param {number} monthlyAmount
 * @returns {{series:{year:number, value:number, invested:number, taxAt27:number, taxAt42:number}[], harvestStartYear:number}}
 */
function computeMonthlySeries(years, yearlyReturn, startCash, monthlyAmount){
    const harvestStartYear = findBestMonthlyHarvestStartYear(years, yearlyReturn, startCash, monthlyAmount);
    let shareValue = startCash, costBasis = startCash, cumulativeInvested = startCash;
    const monthlyFactor = monthlyReturnFactor(yearlyReturn);
    const taxLimit = effectiveTaxLimit();
    const series = [{year:0, value:startCash, invested:startCash, taxAt27:0, taxAt42:0}];

    for(let i=1;i<=years;i++){
        for(let m=1;m<=12;m++){
            shareValue += monthlyAmount;
            costBasis += monthlyAmount;
            cumulativeInvested += monthlyAmount;
            shareValue *= monthlyFactor;
        }

        let taxAt27 = 0, taxAt42 = 0;

        if(i<years){
            if(i>=harvestStartYear){
                const unrealized = shareValue-costBasis;
                if(unrealized>0){
                    const realize = Math.min(unrealized, taxLimit);
                    const tax = realize*AKT_TAX_LOW;
                    shareValue -= tax;
                    costBasis += (realize-tax);
                    taxAt27 = tax;
                }
            }
        } else {
            const finalUnrealized = shareValue-costBasis;
            if(finalUnrealized>0){
                if(finalUnrealized<=taxLimit){
                    taxAt27 = finalUnrealized*AKT_TAX_LOW;
                } else {
                    taxAt27 = taxLimit*AKT_TAX_LOW;
                    taxAt42 = (finalUnrealized-taxLimit)*AKT_TAX_HIGH;
                }
                shareValue -= (taxAt27 + taxAt42);
            }
        }
        series.push({year:i, value:shareValue, invested:cumulativeInvested, taxAt27, taxAt42});
    }
    return {series, harvestStartYear};
}

// ==== FIRE-opsparing ====

/**
 * Formueopbygning frem mod FIRE: et rent vækst-loop uden skatteoptimering
 * (der er intet at "høste" på en opsparing, man endnu ikke har rørt).
 * @param {number} startCash startbeløb i kr.
 * @param {number} monthlyAmount månedlig opsparing i kr.
 * @param {number} yearlyReturn årlig afkastfaktor
 * @param {number} maxYears hvor mange år frem der simuleres
 * @returns {{year:number, value:number}[]} ét punkt pr. år inkl. år 0
 */
function computeFireSeries(startCash, monthlyAmount, yearlyReturn, maxYears){
    const monthlyFactor = monthlyReturnFactor(yearlyReturn);
    let value = startCash;
    const series = [{year:0, value:startCash}];
    for(let i=1;i<=maxYears;i++){
        for(let m=1;m<=12;m++){
            value += monthlyAmount;
            value *= monthlyFactor;
        }
        series.push({year:i, value});
    }
    return series;
}

// ==== Budget ====

/**
 * En budgetposts beløb omregnet til pr. måned. `freq` er antal måneder mellem
 * betalingerne (1 = månedlig, 3 = kvartalsvis, 12 = årlig); mangler den, er
 * posten månedlig. Ugyldige beløb tæller som 0.
 * @param {{amount:number|string, freq?:number}} item
 * @returns {number}
 */
function monthlyAmount(item){
    const amount = parseFloat(item.amount) || 0;
    const freq = parseFloat(item.freq) || 1;
    return amount / freq;
}

/**
 * Summen af posterne i én budgetkategori, pr. måned.
 * @param {Object<string, {label:string, amount:number|string, freq?:number}[]>} items alle poster, nøglet på kategori-id
 * @param {string} catId
 * @returns {number}
 */
function categoryTotal(items, catId){
    return (items[catId] || []).reduce((sum, item) => sum + monthlyAmount(item), 0);
}

/**
 * Hele budgettet opsummeret: månedlig total pr. kategori, samlet sum, og summen
 * pr. 50/30/20-gruppe.
 * @param {{id:string, group:'behov'|'onsker'|'opsparing'}[]} categories
 * @param {Object<string, {amount:number|string, freq?:number}[]>} items
 * @returns {{values:number[], sum:number, groupSums:{behov:number, onsker:number, opsparing:number}}}
 */
function budgetSummary(categories, items){
    const values = categories.map(cat => categoryTotal(items, cat.id));
    const groupSums = {behov:0, onsker:0, opsparing:0};
    categories.forEach((cat, i) => { groupSums[cat.group] += values[i]; });
    return { values, sum: values.reduce((a, b) => a + b, 0), groupSums };
}

/**
 * Et tal til en dansk CSV-fil: komma som decimaltegn og ingen tusindtalspunktummer,
 * så Excel og Numbers læser det som et tal.
 * @param {number} n
 * @returns {string}
 */
function csvNumber(n){
    return String(Math.round(n * 100) / 100).replace('.', ',');
}

/**
 * Hele budgettet som rækker til en CSV-fil, fx til en rådgiver: én række pr.
 * post med beløb pr. måned og pr. år (og om den er en fast udgift), og bagefter en opsummering med
 * 50/30/20-grupperne, samlet budget og - hvis det er udfyldt - penge tilbage.
 * @param {object} p
 * @param {{id:string, label:string, group:string}[]} p.categories i visningsrækkefølge
 * @param {{id:string, label:string}[]} p.groups
 * @param {Object<string, {label:string, amount:number|string, freq?:number}[]>} p.items
 * @param {{months:number, label:string}[]} p.frequencies
 * @param {number} [p.total] det samlede beløb til rådighed (0 = ikke udfyldt)
 * @returns {string[][]}
 */
function budgetExportRows({categories, groups, items, frequencies, total = 0}){
    const groupLabel = id => (groups.find(g => g.id === id) || {label:id}).label;
    const freqLabel = months => (frequencies.find(f => f.months === months) || {label:`hver ${months}. måned`}).label;
    const rows = [['Gruppe', 'Kategori', 'Post', 'Beløb (kr.)', 'Hvor ofte', 'Pr. måned (kr.)', 'Pr. år (kr.)', 'Fast udgift']];
    categories.forEach(cat => (items[cat.id] || []).forEach(item => {
        const monthly = monthlyAmount(item);
        rows.push([groupLabel(cat.group), cat.label, (item.label || '').trim() || '(uden navn)',
            csvNumber(parseFloat(item.amount) || 0), freqLabel(parseFloat(item.freq) || 1), csvNumber(monthly), csvNumber(monthly * 12), item.fixed && !item.fixedUntil ? 'ja' : '']);
    }));

    const {sum, groupSums} = budgetSummary(categories, items);
    const share = v => sum > 0 ? csvNumber(v / sum * 100) : '0';
    rows.push([]);
    rows.push(['Opsummering', '', '', '', '', 'Pr. måned (kr.)', 'Pr. år (kr.)', 'Andel (%)', 'Tommelfingerregel']);
    const rule = {behov:'højst 50 %', onsker:'højst 30 %', opsparing:'mindst 20 %'};
    groups.forEach(g => rows.push([g.label, '', '', '', '', csvNumber(groupSums[g.id] || 0), csvNumber((groupSums[g.id] || 0) * 12), share(groupSums[g.id] || 0), rule[g.id] || '']));
    rows.push(['Samlet budget', '', '', '', '', csvNumber(sum), csvNumber(sum * 12), sum > 0 ? '100' : '0', '']);
    if(total > 0){
        rows.push(['Samlet beløb til rådighed', '', '', '', '', csvNumber(total), csvNumber(total * 12), '', '']);
        rows.push(['Penge tilbage', '', '', '', '', csvNumber(total - sum), csvNumber((total - sum) * 12), '', '']);
    }
    return rows;
}

/**
 * Et kategorinavn, som det sammenlignes: små bogstaver, og "&", "og", "/" og "-" er det samme som et
 * mellemrum - så "Studie/skole", "studie og skole" og "Studie & skole" er samme navn.
 * @param {string} label
 * @returns {string}
 */
function categoryNameKey(label){
    return String(label || '').toLowerCase().replace(/&|\/|-|,|\bog\b/g, ' ').replace(/\s+/g, ' ').trim();
}

// ==== Budget: udgifter i måneden ====

/**
 * Måneden for en dato: '2026-12-03' -> '2026-12'.
 * @param {string} iso
 * @returns {string}
 */
function monthOf(iso){
    return String(iso).slice(0, 7);
}

/**
 * Flytter en måned frem eller tilbage: ('2026-01', -1) -> '2025-12'.
 * @param {string} month 'YYYY-MM'
 * @param {number} delta antal måneder
 * @returns {string}
 */
function shiftMonth(month, delta){
    return addMonthsIso(month + '-01', delta).slice(0, 7);
}

/**
 * Udgifterne i én måned (og evt. én kategori), nyeste først. Samme dag: den senest
 * tilføjede først (id'erne begynder med tidspunktet, de blev lavet).
 * @param {{id:string, date:string, cat:string, amount:number|string, note?:string}[]} expenses
 * @param {string} month 'YYYY-MM'
 * @param {string} [catId] kun udgifterne i denne kategori
 * @returns {{id:string, date:string, cat:string, amount:number|string, note?:string}[]}
 */
function expensesInMonth(expenses, month, catId){
    return expenses
        .filter(e => monthOf(e.date) === month && (!catId || e.cat === catId))
        .sort((a, b) => b.date.localeCompare(a.date) || String(b.id).localeCompare(String(a.id)));
}

/**
 * Hvor meget der er brugt i hver kategori i en måned. Ugyldige beløb tæller som 0, og en fast
 * udgift, der er sprunget over i måneden, tæller ikke.
 * @param {{date:string, cat:string, amount:number|string, skipped?:boolean}[]} expenses
 * @param {string} month 'YYYY-MM'
 * @returns {Object<string, number>} kategori-id -> kr.
 */
function spentByCategory(expenses, month){
    const sums = {};
    expenses.forEach(e => {
        if(monthOf(e.date) === month && !e.skipped) sums[e.cat] = (sums[e.cat] || 0) + (parseFloat(e.amount) || 0);
    });
    return sums;
}

/**
 * Hvordan det går med én kategori: brugt i forhold til månedens budget. Der sammenlignes
 * i hele kroner, som tallene vises.
 *  - ok: under budgettet
 *  - full: præcis hele budgettet er brugt
 *  - over: mere end budgettet er brugt
 *  - nobudget: der er brugt penge i en kategori uden budget
 * @param {number} spent brugt i måneden
 * @param {number} budget kategoriens budget pr. måned
 * @returns {{spent:number, budget:number, left:number, share:number|null, state:'ok'|'full'|'over'|'nobudget'}}
 *   share = brugt / budget (fx 0,82), null uden budget
 */
function budgetUse(spent, budget){
    const s = Math.round(spent), b = Math.round(budget);
    const state = b <= 0 ? (s > 0 ? 'nobudget' : 'ok') : s > b ? 'over' : s === b ? 'full' : 'ok';
    return {spent, budget, left: budget - spent, share: budget > 0 ? spent / budget : null, state};
}

/**
 * Månedens forbrug i budgettet: én række pr. kategori med udgifter i måneden - også de faste - i
 * kategoriernes rækkefølge, og til sidst udgifter i kategorier, der ikke findes her (fx en slettet
 * egen kategori), med unknown = true. Budgettet er hele budgettet pr. måned. En fast udgift, der er
 * fjernet i måneden (skipped), tæller ikke med - men kategorien beholder sin række (med count 0), så
 * den kan medregnes igen, så længe posten stadig er fast i måneden.
 * @param {object} p
 * @param {{id:string}[]} p.categories i visningsrækkefølge
 * @param {Object<string, {amount:number|string, freq?:number, id?:string, fixed?:boolean, fixedFrom?:string, fixedUntil?:string}[]>} p.items budgetposterne
 * @param {{date:string, cat:string, amount:number|string, fixed?:string, skipped?:boolean}[]} p.expenses
 * @param {string} p.month 'YYYY-MM'
 * @param {Object<string, number>} [p.budget] månedens eget budget, kategori-id -> kr. (budgetInMonth). Mangler
 *   det, måles der mod posterne, som de er nu
 * @returns {{rows:(ReturnType<typeof budgetUse> & {catId:string, count:number, fixed:number, unknown?:boolean})[],
 *   spent:number, budget:number, over:number, count:number, fixed:{spent:number, count:number, skipped:number}}}
 *   over = antal kategorier over budget eller uden budget; row.fixed = den del af row.spent, der er faste udgifter;
 *   fixed = månedens faste udgifter (skipped = antal fjernet i måneden)
 */
function monthSpending({categories, items, expenses, month, budget}){
    const budgets = budget || Object.fromEntries(categories.map(c => [c.id, categoryTotal(items, c.id)]));
    const inMonth = expenses.filter(e => monthOf(e.date) === month);
    const counted = inMonth.filter(e => !e.skipped);
    const spent = spentByCategory(counted, month);
    const counts = {}, fixedSums = {};
    counted.forEach(e => {
        counts[e.cat] = (counts[e.cat] || 0) + 1;
        if(e.fixed) fixedSums[e.cat] = (fixedSums[e.cat] || 0) + (parseFloat(e.amount) || 0);
    });
    // Kategorier, hvor en fast udgift kun er fjernet i denne måned: de kan medregnes igen.
    const restorable = new Set(inMonth.filter(e => e.skipped && e.fixed && fixedActiveIn(findFixedItem(items, e.fixed)?.item, month)).map(e => e.cat));
    const shown = id => counts[id] || restorable.has(id);
    const known = new Set(categories.map(c => c.id));
    const row = (id, extra) => ({catId: id, count: counts[id] || 0, fixed: fixedSums[id] || 0, ...extra, ...budgetUse(spent[id] || 0, budgets[id] || 0)});
    const isOver = r => r.state === 'over' || r.state === 'nobudget';
    const rows = categories.filter(c => shown(c.id))
        .map(c => row(c.id, {}))
        .concat(Object.keys(counts).filter(id => !known.has(id)).map(id => row(id, {unknown: true})));
    const fixed = counted.filter(e => e.fixed);
    return {
        rows,
        spent: Object.values(spent).reduce((a, b) => a + b, 0),
        budget: Object.values(budgets).reduce((a, b) => a + b, 0),
        over: rows.filter(isOver).length,
        count: counted.length,
        fixed: {
            spent: Object.values(fixedSums).reduce((a, b) => a + b, 0),
            count: fixed.length,
            skipped: inMonth.filter(e => e.fixed && e.skipped).length
        }
    };
}

/**
 * Kategorien, der er tættest på sin grænse - eller dem, der er over. Til "Denne måned" på Oversigt.
 * En kategori med kun faste udgifter (fx Bolig med huslejen) er ikke "tættest på grænsen" - den er
 * bare betalt - men den kan godt være over budget.
 * @param {ReturnType<typeof monthSpending>['rows']} rows
 * @returns {{over:ReturnType<typeof monthSpending>['rows']}|{closest:ReturnType<typeof monthSpending>['rows'][number]}|null}
 */
function spendWatch(rows){
    const over = rows.filter(r => r.state === 'over' || r.state === 'nobudget');
    if(over.length) return {over};
    const typed = r => Math.round(r.spent) > Math.round(r.fixed || 0);
    const closest = rows.filter(r => !r.unknown && r.budget > 0 && typed(r)).sort((a, b) => b.share - a.share)[0];
    return closest ? {closest} : null;
}

/**
 * Hvad en kategori koster i snit pr. måned: summen af udgifterne i kategorien (de faste med, de
 * fjernede ikke) delt med antallet af måneder. Kun hele måneder før `month` tæller - en måned, der
 * ikke er omme, ville trække snittet ned (de løbende udgifter mangler) eller op (de faste er talt med
 * den 1.) - og kun måneder, hvor man selv har skrevet mindst én udgift ind, så måneder med kun de
 * faste udgifter (fx før man begyndte at skrive ind) ikke ser ud som måneder uden forbrug.
 * Det er de samme måneder, som grafen "Måned for måned" viser (spendingByMonth).
 * @param {object} p
 * @param {{date:string, cat:string, amount:number|string, fixed?:string, skipped?:boolean}[]} p.expenses
 * @param {string} p.catId
 * @param {string} p.month den måned, der er i gang, 'YYYY-MM'
 * @param {number} [p.maxMonths] kun de seneste så mange måneder før den, der er i gang
 * @returns {{average:number, total:number, months:string[]}|null} null, hvis der ingen hele måneder er endnu
 */
function categoryAverage({expenses, catId, month, maxMonths = 12}){
    const earliest = shiftMonth(month, -maxMonths);
    const months = [...new Set(expenses.filter(e => e && !e.fixed && monthOf(e.date) < month && monthOf(e.date) >= earliest).map(e => monthOf(e.date)))].sort();
    if(!months.length) return null;
    const counted = new Set(months);
    const total = expenses.filter(e => e && e.cat === catId && !e.skipped && counted.has(monthOf(e.date)))
        .reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0);
    return {average: total / months.length, total, months};
}

// ==== Budget: budgettet måned for måned ====
// Hver måned måles mod det budget, der gjaldt dengang. Derfor huskes budgettets ændringer med den måned,
// de begynder i: [{date:'2027-01-01', budget:{catMad:4200, ...}, cats:{...}, at:<ms>}] er budgettet fra
// januar 2027 og frem til den næste ændring. budget er kr. pr. måned pr. kategori (kun dem med et beløb),
// cats er navnene på de egne kategorier, så en, der slettes senere, stadig har et navn i de gamle måneder,
// og at er, hvornår budgettet blev ændret - ved en fletning gælder den nyeste for hver måned.
// Et øjebliksbillede ved hvert månedsskifte ville kræve, at appen blev åbnet, og en enhed, der ikke har
// været brugt længe, ville gemme sit gamle budget for måneder, hvor det var ændret på den anden enhed.

/**
 * Budgettet pr. måned pr. kategori, som det er nu - det, der huskes for måneden.
 * @param {{id:string, label:string, group:string, color:string, custom?:boolean}[]} categories
 * @param {Object<string, {amount:number|string, freq?:number}[]>} items
 * @returns {{budget:Object<string, number>, cats?:Object<string, {label:string, group:string, color:string}>}}
 */
function budgetSnapshot(categories, items){
    const budget = {}, cats = {};
    categories.forEach(c => {
        const sum = Math.round(categoryTotal(items, c.id) * 100) / 100;
        if(sum) budget[c.id] = sum;
        if(c.custom) cats[c.id] = {label: c.label, group: c.group, color: c.color};
    });
    return {budget, ...(Object.keys(cats).length ? {cats} : {})};
}

/** Den seneste ændring til og med en måned - eller undefined, hvis der ikke er gemt et budget så tidligt. */
function budgetEntryFor(history, month){
    return history.reduce((found, h) => monthOf(h.date) <= month && (!found || h.date > found.date) ? h : found, undefined);
}

/**
 * Husker budgettet, hvis det er ændret. Kaldes, hver gang "Denne måned" tegnes, ligesom
 * syncFixedExpenses. En ændring gælder fra den måned, den laves i; flere ændringer i samme måned bliver
 * til én, så en måned altid måles mod det budget, den endte med. Er appen lukket i flere måneder, er der
 * intet at gøre: budgettet kan ikke være ændret imens, så det seneste gælder stadig.
 *
 * Første gang gemmes budgettet fra den måned, det sidst blev ændret i (since) - det har jo været det
 * samme siden. Et tomt budget gemmes først, når der har været et.
 * @param {object} p
 * @param {{date:string, budget:Object<string, number>, cats?:object, at:number}[]} p.history
 * @param {ReturnType<typeof budgetSnapshot>} p.snapshot budgettet nu
 * @param {string} p.month denne måned, 'YYYY-MM'
 * @param {number} p.now klokken nu (ms)
 * @param {number} [p.changedAt] hvornår budgettet sidst blev ændret (ms), hvis det vides
 * @param {string} [p.since] måneden for changedAt, 'YYYY-MM'
 * @returns {object[]|null} den nye liste, eller null, hvis intet er ændret
 */
function recordBudget({history, snapshot, month, now, changedAt = 0, since}){
    const {budget, cats = {}} = snapshot;
    const names = c => Object.keys(c).length ? {cats: c} : {};
    if(!history.length){
        if(!Object.keys(budget).length) return null;
        return [{date: (since && since < month ? since : month) + '-01', budget, ...names(cats), at: changedAt}];
    }
    const current = budgetEntryFor(history, month);
    const sameValues = (a, b) => { const keys = new Set([...Object.keys(a), ...Object.keys(b)]); return [...keys].every(k => (a[k] || 0) === (b[k] || 0)); };
    const known = current?.cats || {};
    const sameCat = (a, b) => !!a && a.label === b.label && a.group === b.group && a.color === b.color;
    if(current && sameValues(current.budget, budget) && Object.entries(cats).every(([id, c]) => sameCat(known[id], c))) return null;
    // Navnet på en slettet kategori bliver stående: tidligere måneder kan have udgifter i den.
    const entry = {date: month + '-01', budget, ...names({...known, ...cats}), at: now};
    return history.filter(h => h.date !== entry.date).concat([entry]).sort(byDateThenId);
}

/**
 * Det budget, en måned måles mod. Er månedens eget ikke gemt (den er fra før, budgettet blev husket),
 * bruges det ældste gemte - det er tættest på, og det ændrer sig ikke, når budgettet ændres senere.
 * @param {{date:string, budget:Object<string, number>}[]} history
 * @param {string} month 'YYYY-MM'
 * @returns {{budget:Object<string, number>, saved:boolean, from:string|null}} from = måneden, budgettet er fra;
 *   saved = false, når det ikke er månedens eget
 */
function budgetInMonth(history, month){
    const own = budgetEntryFor(history, month);
    const entry = own || history.reduce((first, h) => !first || h.date < first.date ? h : first, undefined);
    return {budget: entry ? entry.budget : {}, saved: !!own, from: entry ? monthOf(entry.date) : null};
}

/**
 * Egne kategorier, der er slettet, men som de gemte budgetter stadig kender navnet på.
 * @param {{date:string, cats?:Object<string, {label:string, group:string, color:string}>}[]} history
 * @param {{id:string}[]} categories kategorierne, der findes nu
 * @returns {{id:string, label:string, group:string, color:string, deleted:true}[]}
 */
function deletedCategories(history, categories){
    const now = new Set(categories.map(c => c.id));
    const found = new Map();
    history.slice().sort(byDateThenId).forEach(h => Object.entries(h.cats || {}).forEach(([id, c]) => {
        if(!now.has(id)) found.set(id, {id, ...c, deleted: true});
    }));
    return [...found.values()];
}

/**
 * Når en fast post rettes "fra november og frem" i en tidligere måned, skal de gemte budgetter fra
 * november også følge med. Hver måneds budget flyttes med forskellen på det nye beløb og det, posten
 * kostede dengang (månedens egen udgift - eller postens beløb før rettelsen, hvis udgiften var rettet).
 * Måneder før den første gemte får ikke et eget budget af det.
 * @param {object} p
 * @param {{date:string, budget:Object<string, number>, at:number}[]} p.history
 * @param {{date:string, amount:number, fixed?:string, edited?:boolean}[]} p.expenses udgifterne før rettelsen
 * @param {string} p.itemId
 * @param {string} p.catId
 * @param {string} p.month den første måned, rettelsen gælder, 'YYYY-MM'
 * @param {number} p.from postens beløb pr. måned før
 * @param {number} p.to postens beløb pr. måned nu
 * @param {number} p.now klokken nu (ms)
 * @returns {object[]} den nye liste
 */
function changeBudgetFrom({history, expenses, itemId, catId, month, from, to, now}){
    const start = budgetEntryFor(history, month);
    const added = start && monthOf(start.date) < month ? {...start, date: month + '-01'} : null;
    return history.concat(added || []).map(h => {
        const m = monthOf(h.date);
        if(m < month) return h;
        const then = expenses.find(e => e && e.fixed === itemId && monthOf(e.date) === m && !e.edited);
        const delta = to - (then ? parseFloat(then.amount) || 0 : from);
        if(!delta) return h;
        return {...h, budget: {...h.budget, [catId]: Math.max(0, Math.round(((h.budget[catId] || 0) + delta) * 100) / 100)}, at: now};
    }).filter(h => h !== added).sort(byDateThenId);
}

/**
 * Forbruget måned for måned mod hver måneds eget budget: op til maxMonths hele måneder og den, der er i
 * gang (current), til sidst. Begynder ved den første måned, man selv har skrevet en udgift ind.
 * @param {object} p
 * @param {{date:string, cat:string, amount:number|string, fixed?:string, skipped?:boolean}[]} p.expenses
 * @param {{date:string, budget:Object<string, number>}[]} p.history de gemte budgetter
 * @param {string} p.month den måned, der er i gang, 'YYYY-MM'
 * @param {string} [p.catId] kun denne kategori
 * @param {number} [p.maxMonths]
 * @returns {{month:string, spent:number, fixed:number, budget:number, saved:boolean, typed:boolean, current:boolean, state:string}[]}
 *   fixed = den del af spent, der er faste udgifter; saved = budgettet er månedens eget; typed = man har
 *   selv skrevet mindst én udgift ind i måneden; state som i budgetUse
 */
function spendingByMonth({expenses, history, month, catId, maxMonths = 12}){
    const typed = new Set(expenses.filter(e => e && !e.fixed).map(e => monthOf(e.date)));
    const first = [...typed].filter(m => m <= month).sort()[0];
    if(!first) return [];
    const earliest = shiftMonth(month, -maxMonths);
    const sums = new Map();
    expenses.forEach(e => {
        if(!e || e.skipped || (catId && e.cat !== catId)) return;
        const m = monthOf(e.date), amount = parseFloat(e.amount) || 0;
        const sum = sums.get(m) || {spent: 0, fixed: 0};
        sum.spent += amount;
        if(e.fixed) sum.fixed += amount;
        sums.set(m, sum);
    });
    const out = [];
    for(let m = first > earliest ? first : earliest; m <= month; m = shiftMonth(m, 1)){
        const {spent, fixed} = sums.get(m) || {spent: 0, fixed: 0};
        const own = budgetInMonth(history, m);
        const budget = catId ? own.budget[catId] || 0 : Object.values(own.budget).reduce((a, b) => a + b, 0);
        out.push({month: m, spent, fixed, budget, saved: own.saved, typed: typed.has(m), current: m === month, state: budgetUse(spent, budget).state});
    }
    return out;
}

/**
 * Snittet og antallet af måneder over budget i spendingByMonth. Den måned, der er i gang, tæller ikke
 * med, og det gør måneder, hvor man ikke selv har skrevet noget ind, heller ikke (som i categoryAverage).
 * @param {ReturnType<typeof spendingByMonth>} months
 * @returns {{average:number, count:number, over:number, budgeted:number, skipped:number}|null} null, hvis der ingen
 *   hele måneder er endnu; budgeted = måneder med et budget, skipped = hele måneder, der ikke tæller med
 */
function monthsSummary(months){
    const whole = months.filter(m => !m.current);
    const counted = whole.filter(m => m.typed);
    if(!counted.length) return null;
    return {
        average: counted.reduce((sum, m) => sum + m.spent, 0) / counted.length,
        count: counted.length,
        over: counted.filter(m => m.state === 'over').length,
        budgeted: counted.filter(m => m.budget > 0).length,
        skipped: whole.length - counted.length
    };
}

// ==== Budget: faste udgifter ====
// En budgetpost kan være "fast" (husleje, abonnementer, forsikring ...): så tæller den med som brugt
// den 1. i hver måned, uden at man skriver den ind. Den gemmes som en almindelig udgift med et id,
// der er det samme på alle enheder ('fast-2026-12-<postens id>'), så den ikke tælles dobbelt, når
// to backupfiler flettes. Posten får {id, fixed:true, fixedFrom:'YYYY-MM'} og fixedUntil:'YYYY-MM' (den
// sidste måned, den tæller med), når den er stoppet "fra nu af"; udgiften {fixed:<postens id>}, og
// edited, når beløbet er rettet i måneden, eller skipped, når den er fjernet i måneden. En fjernet
// udgift bliver liggende (med skipped), så den ikke kommer igen, når en backupfil flettes ind.

/** Højst så mange måneder tilbage fyldes ind, hvis appen ikke har været åbnet længe. */
const FIXED_FILL_MONTHS = 24;

/**
 * Id'et på en fast udgift i en måned.
 * @param {string} month 'YYYY-MM'
 * @param {string} itemId budgetpostens id
 * @returns {string}
 */
function fixedExpenseId(month, itemId){
    return `fast-${month}-${itemId}`;
}

/**
 * Det, en fast post tæller med pr. måned: beløbet pr. måned, rundet til øre (1.200 kr. pr. år = 100 kr.).
 * @param {{amount:number|string, freq?:number}} item
 * @returns {number}
 */
function fixedMonthlyAmount(item){
    return Math.round(monthlyAmount(item) * 100) / 100;
}

/**
 * Tæller en budgetpost med som fast udgift i en måned? Fra fixedFrom (mangler den, fra nu) og til og
 * med fixedUntil, hvis posten er stoppet.
 * @param {{fixed?:boolean, fixedFrom?:string, fixedUntil?:string}|null|undefined} item
 * @param {string} month 'YYYY-MM'
 * @returns {boolean}
 */
function fixedActiveIn(item, month){
    if(!item || !item.fixed) return false;
    if(/^\d{4}-\d{2}$/.test(item.fixedFrom || '') && month < item.fixedFrom) return false;
    return !(/^\d{4}-\d{2}$/.test(item.fixedUntil || '') && month > item.fixedUntil);
}

/**
 * Er posten fast nu (i denne måned eller senere)? Det er det, fluebenet "Fast udgift" viser.
 * @param {{fixed?:boolean, fixedUntil?:string}} item
 * @param {string} month denne måned, 'YYYY-MM'
 * @returns {boolean}
 */
function fixedNow(item, month){
    return !!(item && item.fixed) && !(/^\d{4}-\d{2}$/.test(item.fixedUntil || '') && item.fixedUntil < month);
}

/**
 * Sætter eller fjerner "fast" på en budgetpost. En post, der bliver fast, får et id (det beholder
 * den, også hvis den bliver almindelig igen) og tæller med fra denne måned. En post, der er stoppet
 * tidligere, starter forfra fra denne måned; tidligere måneder står, som de var. At slå "fast" fra på
 * en post, der allerede er stoppet, ændrer intet - så kan den stadig fylde sine måneder ind på en
 * anden enhed.
 * @param {{label?:string, amount:number|string, freq?:number, id?:string, fixed?:boolean, fixedFrom?:string, fixedUntil?:string}} item
 * @param {boolean} on
 * @param {string} month denne måned, 'YYYY-MM'
 * @param {() => string} newId laver et nyt id
 * @returns {object} en ny post
 */
function setItemFixed(item, on, month, newId){
    const next = {...item};
    const now = fixedNow(item, month);
    if(on){
        if(!next.id) next.id = newId();
        if(!now){ next.fixed = true; next.fixedFrom = month; delete next.fixedUntil; }
        else if(next.fixedUntil) delete next.fixedUntil;
    } else if(now){
        delete next.fixed;
        delete next.fixedFrom;
        delete next.fixedUntil;
    }
    return next;
}

/**
 * Finder en budgetpost på id og giver en ændret kopi af alle posterne.
 * @returns {{items:object, catId:string, index:number}|null}
 */
function withItem(items, itemId, change){
    for(const [catId, list] of Object.entries(items || {})){
        const index = (Array.isArray(list) ? list : []).findIndex(i => i && i.id === itemId);
        if(index >= 0){
            const next = {...items, [catId]: list.slice()};
            next[catId][index] = change({...list[index]});
            return {items: next, catId, index};
        }
    }
    return null;
}

/**
 * "Denne og alle kommende måneder" på en fast udgift: posten stopper som fast fra `month` (den
 * tæller med til og med måneden før), og udgifterne fra `month` og frem fjernes (skipped). Tidligere
 * måneder står, som de var, og posten bliver i budgettet. Er den stoppet, før den nåede at begynde,
 * er den bare ikke fast længere.
 * @param {object} p
 * @param {Object<string, object[]>} p.items
 * @param {{id:string, date:string, fixed?:string, skipped?:boolean}[]} p.expenses
 * @param {string} p.itemId
 * @param {string} p.month den første måned, den ikke tæller med, 'YYYY-MM'
 * @returns {{items:object, expenses:object[]}|null} null, hvis posten ikke findes
 */
function stopFixedFrom({items, expenses, itemId, month}){
    const until = shiftMonth(month, -1);
    const found = withItem(items, itemId, item => {
        const from = /^\d{4}-\d{2}$/.test(item.fixedFrom || '') ? item.fixedFrom : month;
        if(until < from){
            delete item.fixed;
            delete item.fixedFrom;
            delete item.fixedUntil;
        } else if(!item.fixedUntil || until < item.fixedUntil) item.fixedUntil = until;
        return item;
    });
    if(!found) return null;
    return {items: found.items, expenses: expenses.map(e => e && e.fixed === itemId && monthOf(e.date) >= month && !e.skipped ? {...e, skipped: true} : e)};
}

/**
 * "Denne og alle kommende måneder" på et rettet beløb: posten i budgettet får det nye beløb pr.
 * måned (en årlig post: beløbet × 12), og udgifterne fra `month` og frem følger den igen. En udgift,
 * der er fjernet i en af månederne, forbliver fjernet.
 * @param {object} p
 * @param {Object<string, object[]>} p.items
 * @param {{id:string, date:string, amount:number, fixed?:string, edited?:boolean, skipped?:boolean}[]} p.expenses
 * @param {string} p.itemId
 * @param {string} p.month 'YYYY-MM'
 * @param {number} p.amount det nye beløb pr. måned
 * @returns {{items:object, expenses:object[]}|null} null, hvis posten ikke findes
 */
function changeFixedFrom({items, expenses, itemId, month, amount}){
    const found = withItem(items, itemId, item => {
        item.amount = Math.round(amount * (parseFloat(item.freq) || 1) * 100) / 100;
        return item;
    });
    if(!found) return null;
    const monthly = fixedMonthlyAmount(found.items[found.catId][found.index]);
    return {items: found.items, expenses: expenses.map(e => {
        if(!e || e.fixed !== itemId || monthOf(e.date) < month) return e;
        const next = {...e, amount: monthly};
        delete next.edited;
        return next;
    })};
}

/**
 * Bringer de faste udgifter i orden. Kaldes, hver gang "Denne måned" tegnes:
 *  - hver fast post får en udgift den 1. i hver måned fra den blev fast og til nu - eller til den
 *    blev stoppet (fixedUntil) - højst FIXED_FILL_MONTHS måneder tilbage, også i måneder, appen
 *    ikke var åben
 *  - i denne måned følger udgiften posten (beløb, navn og kategori), til man selv retter den; er
 *    posten slettet eller ikke længere fast, forsvinder udgiften (en rettet eller fjernet bliver
 *    stående - en fjernet skal blive ved med at være fjernet, når en backupfil flettes ind)
 *  - tidligere måneder røres ikke - de viser, hvad der blev brugt dengang
 * En post med beløbet 0 tæller ikke.
 * @param {object} p
 * @param {Object<string, {label?:string, amount:number|string, freq?:number, id?:string, fixed?:boolean, fixedFrom?:string, fixedUntil?:string}[]>} p.items
 * @param {{id:string, date:string, cat:string, amount:number, note?:string, fixed?:string, edited?:boolean, skipped?:boolean}[]} p.expenses
 * @param {string} p.month denne måned, 'YYYY-MM'
 * @returns {object[]|null} den nye liste, eller null, hvis intet er ændret
 */
function syncFixedExpenses({items, expenses, month}){
    const fixedItems = new Map();
    Object.entries(items || {}).forEach(([catId, list]) => (Array.isArray(list) ? list : []).forEach(item => {
        if(item && item.fixed && item.id && fixedMonthlyAmount(item) > 0) fixedItems.set(item.id, {item, catId});
    }));
    let changed = false;
    const result = [];
    expenses.forEach(e => {
        if(!e || !e.fixed || monthOf(e.date) !== month){ result.push(e); return; }
        const found = fixedItems.get(e.fixed);
        if(!found || !fixedActiveIn(found.item, month)){
            if(e.edited || e.skipped) result.push(e); else changed = true;
            return;
        }
        const next = {...e, cat: found.catId};
        const note = cleanNote(found.item.label);
        if(note) next.note = note; else delete next.note;
        if(!e.edited) next.amount = fixedMonthlyAmount(found.item);
        if(JSON.stringify(next) !== JSON.stringify(e)) changed = true;
        result.push(next);
    });
    const ids = new Set(result.map(e => e && e.id));
    const earliest = shiftMonth(month, -(FIXED_FILL_MONTHS - 1));
    fixedItems.forEach(({item, catId}) => {
        const from = /^\d{4}-\d{2}$/.test(item.fixedFrom || '') ? item.fixedFrom : month;
        const until = /^\d{4}-\d{2}$/.test(item.fixedUntil || '') && item.fixedUntil < month ? item.fixedUntil : month;
        for(let m = from < earliest ? earliest : from; m <= until; m = shiftMonth(m, 1)){
            const id = fixedExpenseId(m, item.id);
            if(ids.has(id)) continue;
            const entry = {id, date: m + '-01', cat: catId, amount: fixedMonthlyAmount(item)};
            const note = cleanNote(item.label);
            if(note) entry.note = note;
            entry.fixed = item.id;
            result.push(entry);
            ids.add(id);
            changed = true;
        }
    });
    return changed ? result : null;
}

/**
 * Den budgetpost, en fast udgift kommer fra (null, hvis posten er slettet eller ikke længere er fast).
 * @param {Object<string, {id?:string, fixed?:boolean}[]>} items
 * @param {string} itemId
 * @returns {{item:object, catId:string}|null}
 */
function findFixedItem(items, itemId){
    for(const [catId, list] of Object.entries(items || {})){
        const item = (Array.isArray(list) ? list : []).find(i => i && i.id === itemId && i.fixed);
        if(item) return {item, catId};
    }
    return null;
}

// ==== Formue: felterne eller seneste datapunkt ====

const NET_WORTH_ASSET_KEYS = ['netCatKontanter', 'netCatAktier', 'netCatPension', 'netCatFrivaerdi', 'netCatAndet'];
const NET_WORTH_LIQUID_KEYS = ['netCatKontanter', 'netCatAktier'];

/**
 * De formuetal, siden skal vise: felterne, eller - hvis alle felter er tomme
 * eller 0 og der er gemt datapunkter - det seneste datapunkt. Så
 * viser nøgletal, nødopsparing, mål og sammenligning ikke 0, bare fordi
 * felterne er nulstillet.
 * @param {Object<string, number>} fields kategorierne (NET_WORTH_ASSET_KEYS) og debt
 * @param {{date:string}[]} history
 * @returns {{fromSnapshot:boolean, date:string|null, debt:number, assets:number, liquid:number, value:number}
 *   & Object<string, number>} ét tal pr. kategori + summerne
 */
function pickNetWorthFigures(fields, history){
    const keys = NET_WORTH_ASSET_KEYS.concat(['debt']);
    const empty = keys.every(k => !(Number(fields[k]) || 0));
    const latest = (history || []).slice().sort((a, b) => a.date.localeCompare(b.date)).pop() || null;
    const fromSnapshot = empty && !!latest;
    const src = fromSnapshot ? latest : fields;

    const figures = {fromSnapshot, date: fromSnapshot ? latest.date : null};
    keys.forEach(k => { figures[k] = Number(src[k]) || 0; });
    const sumOf = list => list.reduce((sum, k) => sum + figures[k], 0);
    // Ældre datapunkter kan mangle kategorierne, men har altid value (og ofte liquid).
    figures.value = fromSnapshot && typeof latest.value === 'number' ? latest.value : sumOf(NET_WORTH_ASSET_KEYS) - figures.debt;
    figures.liquid = fromSnapshot && typeof latest.liquid === 'number' ? latest.liquid : sumOf(NET_WORTH_LIQUID_KEYS);
    figures.assets = figures.value + figures.debt;
    return figures;
}

// ==== Historik (datapunkter pr. dato) ====

/**
 * Indsætter et datapunkt i en historik, eller erstatter det, der allerede
 * findes på samme dato. Rører ikke den oprindelige liste.
 * @template {{date:string}} T
 * @param {T[]} history
 * @param {T} entry
 * @returns {{history:T[], replaced:T|null}} den nye liste sorteret efter dato, og det erstattede punkt (hvis nogen)
 */
function upsertByDate(history, entry){
    const replaced = history.find(h => h.date === entry.date) || null;
    const next = history.filter(h => h.date !== entry.date).concat([entry]);
    next.sort((a, b) => a.date.localeCompare(b.date));
    return { history: next, replaced };
}

/**
 * Fletter flere datapunkter ind i en historik (fx fra en CSV-import). Punkter
 * med en dato, der allerede findes, erstatter det gamle.
 * @template {{date:string}} T
 * @param {T[]} history
 * @param {T[]} entries
 * @returns {{history:T[], replacedDates:string[], addedCount:number}}
 */
function mergeByDate(history, entries){
    const existing = new Set(history.map(h => h.date));
    const byDate = new Map(history.map(h => [h.date, h]));
    entries.forEach(e => byDate.set(e.date, e));
    const incomingDates = [...new Set(entries.map(e => e.date))];
    const replacedDates = incomingDates.filter(d => existing.has(d)).sort();
    const next = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
    return { history: next, replacedDates, addedCount: incomingDates.length - replacedDates.length };
}

// ==== Ændringer mellem datapunkter og de bedste perioder ====

/**
 * Ændringen fra hvert datapunkt til det næste. Beregnes altid ud fra
 * historikken (gemmes ikke), så den passer, også når punkter rettes eller slettes.
 * gain er ændringen minus pengene sat ind i perioden - for porteføljen er det
 * afkastet; for formuen er der ingen indskud at trække fra, så gain = change.
 * @param {{date:string}[]} history sorteret efter dato
 * @param {(h:Object) => number} valueOf værdien i et datapunkt
 * @param {(h:Object) => number} [flowOf] penge sat ind (+) eller hævet (−) siden forrige punkt
 * @returns {{from:string, to:string, days:number, change:number, gain:number, pct:number|null}[]}
 *   pct = gain i forhold til værdien ved periodens start (null, hvis den var 0 eller negativ)
 */
function periodChanges(history, valueOf, flowOf = () => 0){
    const sorted = history.slice().sort((a, b) => a.date.localeCompare(b.date));
    const out = [];
    for(let i = 1; i < sorted.length; i++){
        const prev = sorted[i - 1], cur = sorted[i];
        const start = valueOf(prev) || 0;
        const change = (valueOf(cur) || 0) - start;
        const gain = change - (flowOf(cur) || 0);
        out.push({
            from: prev.date, to: cur.date,
            days: Math.round((Date.parse(cur.date) - Date.parse(prev.date)) / 86400000),
            change, gain,
            pct: start > 0 ? gain / start : null
        });
    }
    return out;
}

/**
 * De perioder med størst stigning (gain), højst n og kun dem, der steg.
 * @param {ReturnType<typeof periodChanges>} changes
 * @param {number} [n]
 */
function bestPeriods(changes, n = 3){
    return changes.filter(c => c.gain > 0).sort((a, b) => b.gain - a.gain).slice(0, n);
}

// ==== År for år og prognose ====

/**
 * ISO-dato flyttet et antal hele måneder; bliver dagen for stor (31. → februar),
 * bruges månedens sidste dag.
 * @param {string} iso
 * @param {number} months
 * @returns {string}
 */
function addMonthsIso(iso, months){
    const [y, m, d] = iso.split('-').map(Number);
    const total = (y * 12 + (m - 1)) + months;
    const ny = Math.floor(total / 12), nm = total % 12 + 1;
    const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
    return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/** Perioderne, en tidsvælger på en graf kan tilbyde (i år). */
const PERIOD_CHOICES = [1, 3, 5, 10, 15, 20, 25, 30, 40, 50];

/**
 * De perioder (1, 3, 5, 10 år ...), som dataene rækker til. En periode, der er mindst
 * lige så lang som dataene, udelades - den ville vise det samme som "Alt".
 * @param {string} firstIso første datapunkt
 * @param {string} lastIso seneste datapunkt
 * @returns {number[]} antal år, kortest først
 */
function periodChoices(firstIso, lastIso){
    const span = (Date.parse(lastIso) - Date.parse(firstIso)) / (365.25 * DAY_MS);
    return PERIOD_CHOICES.filter(y => y < span);
}

/**
 * Et år ad gangen: værdien ved årets start (seneste datapunkt før 1. januar,
 * ellers årets første), ved årets slutning (årets seneste datapunkt), ændringen,
 * pengene sat ind i løbet af året og afkastet (ændring minus indskud).
 * pct = afkast i forhold til startværdien plus halvdelen af indskuddene
 * (indskuddene har i snit kun været der halvdelen af tiden).
 * @param {{date:string}[]} history
 * @param {(h:Object) => number} valueOf
 * @param {(h:Object) => number} [flowOf] indskud (+) / udbetalinger (−) i hvert datapunkt
 * @returns {{year:number, startDate:string, endDate:string, fromPreviousYear:boolean, start:number, end:number,
 *   change:number, flows:number, gain:number, pct:number|null}[]} nyeste år først
 */
function yearSummary(history, valueOf, flowOf = () => 0){
    const sorted = history.slice().sort((a, b) => a.date.localeCompare(b.date));
    const years = [...new Set(sorted.map(h => Number(h.date.slice(0, 4))))];
    return years.map(year => {
        const inYear = sorted.filter(h => Number(h.date.slice(0, 4)) === year);
        const before = sorted.filter(h => Number(h.date.slice(0, 4)) < year).at(-1);
        const startPoint = before || inYear[0];
        const endPoint = inYear.at(-1);
        // Indskud fra datapunkterne efter startpunktet (startpunktets eget indskud er en del af startværdien).
        const flows = inYear.filter(h => h !== startPoint).reduce((s, h) => s + (flowOf(h) || 0), 0);
        const start = valueOf(startPoint) || 0, end = valueOf(endPoint) || 0;
        const change = end - start, gain = change - flows;
        const base = start + flows / 2;
        return {year, startDate: startPoint.date, endDate: endPoint.date, fromPreviousYear: !!before,
            start, end, change, flows, gain, pct: base > 0 && startPoint !== endPoint ? gain / base : null};
    }).filter(y => y.startDate !== y.endDate).reverse();
}

/**
 * Prognose: fortsætter tempoet fra det seneste år (monthlyTrend) et antal
 * måneder frem fra seneste datapunkt - en ret linje, ikke et løfte.
 * @param {{date:string}[]} history sorteret efter dato
 * @param {string} key fx 'value'
 * @param {number} [months]
 * @returns {{trend:number, from:{date:string, value:number}, to:{date:string, value:number}}|null}
 */
function projectTrend(history, key, months = 24){
    const trend = monthlyTrend(history, key);
    if(trend === null) return null;
    const last = history.at(-1);
    return {trend, from:{date:last.date, value:last[key] || 0}, to:{date:addMonthsIso(last.date, months), value:(last[key] || 0) + trend * months}};
}

/**
 * Hvornår et beløb nås i prognosens tempo.
 * @param {{trend:number, from:{date:string, value:number}}} projection
 * @param {number} target
 * @returns {string|null} ISO-dato (månedsskridt), eller null hvis tempoet ikke fører dertil
 */
function projectionReaches(projection, target){
    if(!projection || target <= projection.from.value || projection.trend <= 0) return null;
    return addMonthsIso(projection.from.date, Math.ceil((target - projection.from.value) / projection.trend));
}

// ==== Synkronisering mellem enheder via en fil ====

/**
 * Sammenligner dataene på denne enhed med en fil fra en anden enhed, del for
 * del (nøgle for nøgle i localStorage). Intet overskrives her - planen viser
 * bare, hvad der er forskelligt, så brugeren kan vælge.
 *  - same: ens på begge
 *  - onlyLocal: findes kun her (beholdes)
 *  - added: findes kun i filen (hentes)
 *  - history: historik (formue/portefølje) - datoerne flettes; dates = nye datoer
 *    fra filen, conflicts = datoer med forskellige tal. Lister med id (fx
 *    budgettets udgifter) flettes på samme måde, men på id: så er by = 'id', og
 *    dates og conflicts er id'er
 *  - differs: forskellig på de to - brugeren vælger; newer siger, hvilken der
 *    senest er ændret (null, hvis det ikke vides)
 * @param {object} p
 * @param {Object<string, *>} p.local
 * @param {Object<string, number>} p.localTimes hvornår hver del sidst blev ændret her (ms)
 * @param {Object<string, *>} p.incoming
 * @param {Object<string, number>} p.incomingTimes
 * @param {string[]} p.keys de dele, der sammenlignes
 * @param {string[]} p.historyKeys dele, der er lister af {date, ...}
 * @param {string[]} [p.idKeys] dele, der er lister af {id, date, ...}
 * @param {string[]} [p.newestKeys] historikker af {date, at, ...}, hvor den senest ændrede (at) gælder for hver
 *   dato, så der ikke er noget at vælge (de gemte budgetter): dates er så både nye og nyere datoer fra filen
 * @returns {{key:string, kind:string, newer:'local'|'incoming'|null, by?:'id', newest?:true, dates?:string[], conflicts?:string[]}[]}
 */
function planSync({local, localTimes = {}, incoming, incomingTimes = {}, keys, historyKeys = [], idKeys = [], newestKeys = []}){
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    return keys.map(key => {
        const hasLocal = local[key] !== undefined && local[key] !== null;
        const hasIncoming = incoming[key] !== undefined && incoming[key] !== null;
        const lt = localTimes[key] || 0, it = incomingTimes[key] || 0;
        const newer = lt && it ? (it > lt ? 'incoming' : 'local') : null;
        if(!hasIncoming) return {key, kind: hasLocal ? 'onlyLocal' : 'same', newer:null};
        if(!hasLocal) return {key, kind:'added', newer:'incoming'};
        if(same(local[key], incoming[key])) return {key, kind:'same', newer:null};
        const by = idKeys.includes(key) ? 'id' : historyKeys.includes(key) ? 'date' : null;
        if(newestKeys.includes(key) && Array.isArray(local[key]) && Array.isArray(incoming[key])){
            const mine = new Map(local[key].map(h => [h.date, h]));
            const dates = incoming[key].filter(h => isNewerEntry(h, mine.get(h.date))).map(h => h.date).sort();
            return dates.length ? {key, kind:'history', newer, newest:true, dates, conflicts:[]} : {key, kind:'same', newer:null};
        }
        if(by && Array.isArray(local[key]) && Array.isArray(incoming[key])){
            const mine = new Map(local[key].map(h => [h[by], h]));
            const dates = [], conflicts = [];
            incoming[key].forEach(h => {
                if(!mine.has(h[by])) dates.push(h[by]);
                else if(!same(mine.get(h[by]), h)) conflicts.push(h[by]);
            });
            return {key, kind:'history', newer, ...(by === 'id' ? {by} : {}), dates: dates.sort(), conflicts: conflicts.sort()};
        }
        return {key, kind:'differs', newer};
    });
}

/** Skal filens punkt bruges i en liste, hvor den nyeste ændring gælder? Ja, hvis datoen ikke findes her, eller filens er nyere. */
function isNewerEntry(theirs, mine){
    return !mine || (Number(theirs.at) || 0) > (Number(mine.at) || 0);
}

/** Rækkefølgen i en flettet liste: efter dato, og på samme dato efter id. */
function byDateThenId(a, b){
    return String(a.date).localeCompare(String(b.date)) || String(a.id ?? '').localeCompare(String(b.id ?? ''));
}

/**
 * Bygger resultatet af en synkronisering ud fra planen og brugerens valg.
 * Historikker flettes altid (ingen datoer går tabt); ved datoer med forskellige
 * tal og ved dele, der er forskellige, bruges choices[key] ('local' eller
 * 'incoming'), ellers den senest ændrede, ellers filens.
 * @param {ReturnType<typeof planSync>} plan
 * @param {Object<string, *>} local
 * @param {Object<string, *>} incoming
 * @param {Object<string, 'local'|'incoming'>} [choices]
 * @returns {{changes:Object<string, *>, chosen:Object<string, 'local'|'incoming'|'merged'>}} changes = kun de dele, der skal skrives
 */
function applySync(plan, local, incoming, choices = {}){
    const changes = {}, chosen = {};
    plan.forEach(item => {
        const pick = choices[item.key] || item.newer || 'incoming';
        if(item.kind === 'added'){ changes[item.key] = incoming[item.key]; chosen[item.key] = 'incoming'; }
        else if(item.kind === 'differs' && pick === 'incoming'){ changes[item.key] = incoming[item.key]; chosen[item.key] = 'incoming'; }
        else if(item.kind === 'history'){
            const by = item.by || 'date';
            const merged = new Map(local[item.key].map(h => [h[by], h]));
            incoming[item.key].forEach(h => {
                if(item.newest ? isNewerEntry(h, merged.get(h[by])) : !merged.has(h[by]) || pick === 'incoming') merged.set(h[by], h);
            });
            changes[item.key] = [...merged.values()].sort(byDateThenId);
            chosen[item.key] = 'merged';
        }
    });
    return {changes, chosen};
}

/**
 * De felter, der er forskellige mellem to datapunkter - bruges til at vise
 * præcis hvad en overskrivning ændrer. Manglende felter tæller som 0.
 * @param {Object} oldEntry
 * @param {Object} newEntry
 * @param {[string, string][]} fields par af [nøgle, visningsnavn]
 * @returns {{key:string, label:string, from:number, to:number}[]}
 */
function changedFields(oldEntry, newEntry, fields){
    return fields
        .map(([key, label]) => ({key, label, from: oldEntry[key] || 0, to: newEntry[key] || 0}))
        .filter(c => c.from !== c.to);
}

/**
 * Omsætter en dato fra en CSV-fil til 'YYYY-MM-DD'. Forstår vores eget format
 * og de danske formater, Excel og Numbers ofte gemmer i (31-08-2026,
 * 31.08.2026, 31/08/2026, også med 1-cifret dag/måned).
 * @param {string} str
 * @returns {string|null} ISO-datoen, eller null hvis den ikke er en gyldig dato
 */
function normalizeDate(str){
    if(!str) return null;
    const s = String(str).trim();
    let y, m, d, match;
    if((match = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))){ [, y, m, d] = match; }
    else if((match = s.match(/^(\d{1,2})[-./](\d{1,2})[-./](\d{4})$/))){ [, d, m, y] = match; }
    else return null;
    const iso = `${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
    const date = new Date(iso + 'T00:00:00Z');
    return !isNaN(date) && date.toISOString().slice(0, 10) === iso ? iso : null;
}

// ==== Formue: placering i forhold til andre danskere ====

/**
 * CEPOS: nettoformue efter alder, én række pr. alder fra 18 til 90 år, med
 * gennemsnit og percentilgrænser (p10 = bund 10 %, p90 = top 10 % osv.).
 * Beregnet ud fra 2024-data opregnet til 2026-niveau med lønudviklingen;
 * pensionsformuen er opgjort efter en beregnet skat på 40 %. Afrundet til
 * nærmeste 1.000 kr. Kilde: CEPOS-beregninger på Danmarks Statistiks
 * personregistre (cepos.dk, 26. februar 2026).
 * @type {{age:number, avg:number, p10:number, p25:number, p50:number, p75:number, p90:number, p95:number, p99:number}[]}
 */
const CEPOS_WEALTH_TABLE = [
    {age:18, avg:209000, p10:3000, p25:10000, p50:37000, p75:90000, p90:181000, p95:300000, p99:1052000},
    {age:19, avg:182000, p10:3000, p25:12000, p50:43000, p75:106000, p90:221000, p95:362000, p99:1200000},
    {age:20, avg:200000, p10:3000, p25:17000, p50:58000, p75:139000, p90:277000, p95:450000, p99:1478000},
    {age:21, avg:280000, p10:3000, p25:22000, p50:78000, p75:183000, p90:372000, p95:617000, p99:1841000},
    {age:22, avg:288000, p10:0, p25:20000, p50:73000, p75:190000, p90:437000, p95:749000, p99:2191000},
    {age:23, avg:381000, p10:-12000, p25:18000, p50:72000, p75:196000, p90:482000, p95:825000, p99:2298000},
    {age:24, avg:320000, p10:-36000, p25:17000, p50:76000, p75:215000, p90:552000, p95:927000, p99:2645000},
    {age:25, avg:358000, p10:-62000, p25:15000, p50:82000, p75:238000, p90:615000, p95:1009000, p99:2984000},
    {age:26, avg:390000, p10:-90000, p25:13000, p50:96000, p75:279000, p90:693000, p95:1106000, p99:3177000},
    {age:27, avg:480000, p10:-121000, p25:13000, p50:115000, p75:341000, p90:801000, p95:1256000, p99:3544000},
    {age:28, avg:463000, p10:-143000, p25:13000, p50:145000, p75:423000, p90:931000, p95:1409000, p99:3918000},
    {age:29, avg:548000, p10:-162000, p25:16000, p50:178000, p75:508000, p90:1059000, p95:1564000, p99:4097000},
    {age:30, avg:561000, p10:-178000, p25:21000, p50:212000, p75:594000, p90:1199000, p95:1778000, p99:4507000},
    {age:31, avg:676000, p10:-187000, p25:27000, p50:255000, p75:696000, p90:1349000, p95:1955000, p99:4856000},
    {age:32, avg:711000, p10:-186000, p25:37000, p50:296000, p75:786000, p90:1494000, p95:2151000, p99:5208000},
    {age:33, avg:787000, p10:-187000, p25:46000, p50:343000, p75:877000, p90:1636000, p95:2353000, p99:5638000},
    {age:34, avg:815000, p10:-178000, p25:57000, p50:390000, p75:976000, p90:1791000, p95:2546000, p99:6137000},
    {age:35, avg:991000, p10:-171000, p25:70000, p50:442000, p75:1089000, p90:1960000, p95:2768000, p99:6541000},
    {age:36, avg:1063000, p10:-151000, p25:88000, p50:502000, p75:1187000, p90:2124000, p95:2993000, p99:6893000},
    {age:37, avg:1197000, p10:-133000, p25:108000, p50:561000, p75:1286000, p90:2306000, p95:3282000, p99:8159000},
    {age:38, avg:1295000, p10:-110000, p25:131000, p50:629000, p75:1425000, p90:2534000, p95:3585000, p99:8603000},
    {age:39, avg:1356000, p10:-88000, p25:154000, p50:689000, p75:1534000, p90:2700000, p95:3854000, p99:8948000},
    {age:40, avg:1547000, p10:-55000, p25:178000, p50:750000, p75:1627000, p90:2899000, p95:4124000, p99:10096000},
    {age:41, avg:1728000, p10:-35000, p25:202000, p50:821000, p75:1766000, p90:3130000, p95:4508000, p99:11523000},
    {age:42, avg:1803000, p10:-16000, p25:234000, p50:895000, p75:1863000, p90:3296000, p95:4721000, p99:11556000},
    {age:43, avg:1881000, p10:-9000, p25:269000, p50:967000, p75:1978000, p90:3547000, p95:5041000, p99:13206000},
    {age:44, avg:2022000, p10:0, p25:305000, p50:1040000, p75:2118000, p90:3780000, p95:5461000, p99:14794000},
    {age:45, avg:2169000, p10:6000, p25:359000, p50:1130000, p75:2264000, p90:4032000, p95:5841000, p99:16171000},
    {age:46, avg:2335000, p10:17000, p25:415000, p50:1227000, p75:2401000, p90:4276000, p95:6237000, p99:17793000},
    {age:47, avg:2541000, p10:26000, p25:457000, p50:1300000, p75:2532000, p90:4466000, p95:6531000, p99:19003000},
    {age:48, avg:2654000, p10:44000, p25:518000, p50:1387000, p75:2681000, p90:4712000, p95:6873000, p99:19927000},
    {age:49, avg:2981000, p10:61000, p25:564000, p50:1460000, p75:2796000, p90:4938000, p95:7260000, p99:23123000},
    {age:50, avg:3073000, p10:72000, p25:602000, p50:1559000, p75:2936000, p90:5234000, p95:7739000, p99:24444000},
    {age:51, avg:3154000, p10:88000, p25:645000, p50:1608000, p75:3050000, p90:5416000, p95:8099000, p99:25652000},
    {age:52, avg:3349000, p10:105000, p25:693000, p50:1683000, p75:3164000, p90:5621000, p95:8392000, p99:28110000},
    {age:53, avg:3433000, p10:122000, p25:724000, p50:1733000, p75:3272000, p90:5876000, p95:8859000, p99:28510000},
    {age:54, avg:3515000, p10:117000, p25:730000, p50:1755000, p75:3312000, p90:5927000, p95:8950000, p99:27685000},
    {age:55, avg:3630000, p10:140000, p25:770000, p50:1808000, p75:3420000, p90:6156000, p95:9285000, p99:29180000},
    {age:56, avg:3689000, p10:139000, p25:798000, p50:1869000, p75:3527000, p90:6321000, p95:9452000, p99:31693000},
    {age:57, avg:3834000, p10:167000, p25:844000, p50:1943000, p75:3643000, p90:6499000, p95:9865000, p99:32804000},
    {age:58, avg:3761000, p10:196000, p25:904000, p50:2005000, p75:3752000, p90:6602000, p95:9871000, p99:30746000},
    {age:59, avg:3795000, p10:206000, p25:931000, p50:2074000, p75:3880000, p90:6884000, p95:10203000, p99:31304000},
    {age:60, avg:3924000, p10:211000, p25:927000, p50:2085000, p75:3909000, p90:6891000, p95:10409000, p99:31045000},
    {age:61, avg:4074000, p10:231000, p25:992000, p50:2185000, p75:4076000, p90:7149000, p95:10632000, p99:33052000},
    {age:62, avg:4054000, p10:242000, p25:1021000, p50:2248000, p75:4157000, p90:7253000, p95:10630000, p99:32270000},
    {age:63, avg:4118000, p10:268000, p25:1083000, p50:2332000, p75:4305000, p90:7365000, p95:10884000, p99:30486000},
    {age:64, avg:4130000, p10:262000, p25:1096000, p50:2396000, p75:4410000, p90:7535000, p95:11009000, p99:30214000},
    {age:65, avg:4238000, p10:299000, p25:1144000, p50:2436000, p75:4499000, p90:7623000, p95:10898000, p99:30245000},
    {age:66, avg:4213000, p10:315000, p25:1122000, p50:2414000, p75:4479000, p90:7573000, p95:10908000, p99:29313000},
    {age:67, avg:4126000, p10:301000, p25:1094000, p50:2419000, p75:4437000, p90:7563000, p95:10824000, p99:28348000},
    {age:68, avg:4125000, p10:295000, p25:1042000, p50:2375000, p75:4409000, p90:7473000, p95:10788000, p99:28531000},
    {age:69, avg:3885000, p10:272000, p25:978000, p50:2292000, p75:4327000, p90:7413000, p95:10807000, p99:28046000},
    {age:70, avg:3855000, p10:239000, p25:882000, p50:2167000, p75:4170000, p90:7237000, p95:10353000, p99:25262000},
    {age:71, avg:3608000, p10:226000, p25:798000, p50:2051000, p75:4068000, p90:6993000, p95:10112000, p99:25168000},
    {age:72, avg:3647000, p10:216000, p25:766000, p50:2009000, p75:4035000, p90:7004000, p95:10309000, p99:26839000},
    {age:73, avg:3647000, p10:203000, p25:708000, p50:1944000, p75:4002000, p90:7083000, p95:10323000, p99:26023000},
    {age:74, avg:3609000, p10:192000, p25:647000, p50:1825000, p75:3833000, p90:6787000, p95:9949000, p99:26888000},
    {age:75, avg:3401000, p10:186000, p25:626000, p50:1805000, p75:3769000, p90:6753000, p95:9896000, p99:24987000},
    {age:76, avg:3544000, p10:179000, p25:599000, p50:1768000, p75:3735000, p90:6788000, p95:10094000, p99:27814000},
    {age:77, avg:3395000, p10:176000, p25:568000, p50:1701000, p75:3657000, p90:6651000, p95:9944000, p99:26016000},
    {age:78, avg:3480000, p10:160000, p25:533000, p50:1652000, p75:3586000, p90:6732000, p95:10046000, p99:27963000},
    {age:79, avg:3454000, p10:143000, p25:475000, p50:1541000, p75:3462000, p90:6533000, p95:9832000, p99:26813000},
    {age:80, avg:3470000, p10:136000, p25:440000, p50:1484000, p75:3328000, p90:6293000, p95:9408000, p99:27360000},
    {age:81, avg:3264000, p10:125000, p25:408000, p50:1412000, p75:3258000, p90:6266000, p95:9445000, p99:25793000},
    {age:82, avg:3056000, p10:116000, p25:370000, p50:1312000, p75:3095000, p90:6021000, p95:9032000, p99:23585000},
    {age:83, avg:3084000, p10:106000, p25:327000, p50:1237000, p75:2897000, p90:5597000, p95:8554000, p99:25328000},
    {age:84, avg:2867000, p10:97000, p25:298000, p50:1154000, p75:2745000, p90:5353000, p95:8070000, p99:21852000},
    {age:85, avg:2506000, p10:97000, p25:287000, p50:1108000, p75:2708000, p90:5392000, p95:8058000, p99:18545000},
    {age:86, avg:2565000, p10:102000, p25:285000, p50:1076000, p75:2644000, p90:5190000, p95:7882000, p99:20458000},
    {age:87, avg:2413000, p10:94000, p25:260000, p50:1024000, p75:2558000, p90:4905000, p95:7244000, p99:19130000},
    {age:88, avg:2370000, p10:90000, p25:250000, p50:970000, p75:2461000, p90:4878000, p95:7422000, p99:19636000},
    {age:89, avg:2159000, p10:86000, p25:243000, p50:934000, p75:2316000, p90:4756000, p95:7003000, p99:17386000},
    {age:90, avg:2331000, p10:81000, p25:224000, p50:883000, p75:2310000, p90:4695000, p95:7073000, p99:16473000}
];

// CEPOS tæller pensionen efter en beregnet skat på 40 %, så brugerens pension
// skal regnes om på samme måde, før formuerne kan sammenlignes.
const CEPOS_PENSION_TAX = 0.40;
const CEPOS_SOURCE = { dataYear: 2024, level: 2026, published: '2026-02-26',
    url: 'https://cepos.dk/artikler/0130-hvor-stor-formue-har-du-sammenlignet-med-andre-pa-din-alder/' };

/**
 * Rækken for en alder (klemt til 18-90, da tabellen har én række pr. alder).
 * @param {number} age
 * @returns {{age:number, avg:number, p10:number, p25:number, p50:number, p75:number, p90:number, p95:number, p99:number}}
 */
function findWealthRow(age){
    const clamped = Math.max(18, Math.min(90, Math.round(age)));
    return CEPOS_WEALTH_TABLE[clamped - 18];
}

/**
 * Nettoformuen opgjort som i CEPOS' tal: pensionen tæller med efter en
 * beregnet skat på 40 %.
 * @param {number} netWorth nettoformue med pensionen før skat
 * @param {number} pension pensionsformuen før skat
 * @returns {number}
 */
function comparableNetWorth(netWorth, pension){
    return netWorth - Math.max(0, pension) * CEPOS_PENSION_TAX;
}

/**
 * Cirka-percentil for en nettoformue i sin aldersgruppe: interpolerer lineært
 * imellem de kendte procentgrænser (10/25/50/75/90/95/99).
 * @param {number} netWorth nettoformue i kr.
 * @param {{p10:number, p25:number, p50:number, p75:number, p90:number, p95:number, p99:number}} row aldersrækken fra findWealthRow
 * @returns {number} 0-100, hvor 50 betyder "mere end halvdelen af aldersgruppen"
 */
function estimatePercentile(netWorth, row){
    const points = [
        {p:0, v: row.p10 - (row.p25 - row.p10)},
        {p:10, v: row.p10},
        {p:25, v: row.p25},
        {p:50, v: row.p50},
        {p:75, v: row.p75},
        {p:90, v: row.p90},
        {p:95, v: row.p95},
        {p:99, v: row.p99},
        {p:100, v: row.p99 + (row.p99 - row.p95)}
    ];
    for(let i=1; i<points.length; i++){
        if(netWorth <= points[i].v){
            const a = points[i-1], b = points[i];
            const frac = (netWorth - a.v) / ((b.v - a.v) || 1);
            return Math.max(0, Math.min(100, Math.round(a.p + frac*(b.p-a.p))));
        }
    }
    return 100;
}

// ==== Parsing af danske tal og CSV ====

/**
 * Fortolker et dansk formateret beløb: punktum som tusindtalsseparator, komma
 * som decimaltegn (fx "10.099,00 kr." eller vores eget "10.099 kr.").
 * @param {string|null|undefined} str
 * @returns {number} afrundet til hele kroner; 0 hvis tomt eller ugyldigt
 */
function parseDanishAmount(str){
    if(!str) return 0;
    let cleaned = str.toString().trim();
    cleaned = cleaned.replace(/[^\d,.-]/g, '');   // fjern "kr.", mellemrum osv.
    cleaned = cleaned.replace(/\./g, '');          // fjern tusindtalspunktummer
    cleaned = cleaned.replace(',', '.');           // komma -> decimalpunktum
    const num = parseFloat(cleaned);
    return isNaN(num) ? 0 : Math.round(num);
}

/**
 * Læser ét tal skrevet på dansk eller med punktum som decimaltegn.
 * "1.000" og "1.000.000" er tusinder, "2,5" og "2.5" er to en halv, "1.000,50"
 * er tusind og en halv. Et punktum efterfulgt af præcis tre cifre er tusinder
 * (som i dansk), undtagen efter "0" - "0.125" er et decimaltal.
 * @param {string} token kun cifre, punktum og komma
 * @returns {number|null} null hvis det ikke er et gyldigt tal
 */
function parseNumberToken(token){
    if(!/^[\d.,]+$/.test(token) || !/\d/.test(token)) return null;
    const dots = (token.match(/\./g) || []).length;
    const commas = (token.match(/,/g) || []).length;
    let plain;
    if(dots && commas){
        // "1.000,50": punktum er tusinder, komma er decimaltegn
        if(commas > 1 || !/^\d{1,3}(\.\d{3})+,\d*$/.test(token)) return null;
        plain = token.replace(/\./g, '').replace(',', '.');
    } else if(commas){
        if(commas > 1) return null;
        plain = token.replace(',', '.');
    } else if(dots > 1 || /^[1-9]\d{0,2}\.\d{3}$/.test(token)){
        if(!/^\d{1,3}(\.\d{3})+$/.test(token)) return null;
        plain = token.replace(/\./g, '');
    } else {
        plain = token;
    }
    if(plain === '.' ) return null;
    const n = Number(plain);
    return isFinite(n) ? n : null;
}

/**
 * Regner et lille regnestykke ud, så man kan skrive fx "12.500 + 3.200" eller
 * "450 * 12" i et talfelt. Forstår + − * / (også × og ÷), parenteser, fortegn
 * og danske tal (se parseNumberToken). "kr." og mellemrum ignoreres.
 * Evaluerer uden eval() - kun tal og de fire regnearter.
 * @param {string} text
 * @returns {number|null} resultatet, eller null hvis det ikke kan regnes ud
 *   (ufuldstændigt, ugyldigt eller division med 0)
 */
function parseAmount(text){
    if(text === null || text === undefined) return null;
    const src = String(text).replace(/kr\.?/gi, '').replace(/[\s ]/g, '')
        .replace(/[×xX]/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-');
    if(!src) return null;
    const tokens = src.match(/[\d.,]+|[-+*/()]|./g);
    let i = 0;
    const peek = () => tokens[i];

    function number(){
        const t = tokens[i];
        if(t === '('){
            i++;
            const v = sum();
            if(tokens[i] !== ')') throw 0;
            i++;
            return v;
        }
        if(t === '-' || t === '+'){ i++; const v = number(); return t === '-' ? -v : v; }
        const n = t === undefined ? null : parseNumberToken(t);
        if(n === null) throw 0;
        i++;
        return n;
    }
    function product(){
        let v = number();
        while(peek() === '*' || peek() === '/'){
            const op = tokens[i++];
            const r = number();
            if(op === '/' && r === 0) throw 0;
            v = op === '*' ? v * r : v / r;
        }
        return v;
    }
    function sum(){
        let v = product();
        while(peek() === '+' || peek() === '-'){
            const op = tokens[i++];
            const r = product();
            v = op === '+' ? v + r : v - r;
        }
        return v;
    }

    try{
        const v = sum();
        if(i !== tokens.length || !isFinite(v)) return null;
        return Math.round(v * 1e10) / 1e10;   // 0,1 + 0,2 = 0,3 - ikke 0,30000000000000004
    } catch(e){
        return null;
    }
}

/**
 * Er teksten et regnestykke (og ikke bare ét tal, evt. med fortegn)?
 * @param {string} text
 * @returns {boolean}
 */
function isExpression(text){
    return /\d\s*[-+*/×xX÷−–]|[()]/.test(String(text).trim().replace(/^[-+−–]/, ''));
}

/**
 * Finder overskriftsrækken ved at lede efter "Dato" i de første fem linjer -
 * Numbers/Excel indsætter sommetider en ekstra "tabelnavn"-linje øverst.
 * @param {string[][]} rows rækker fra parseCSV
 * @returns {number} indeks for overskriftsrækken, eller -1
 */
function findHeaderRowIndex(rows){
    for(let i=0; i<Math.min(rows.length, 5); i++){
        if(rows[i].includes('Dato')) return i;
    }
    return -1;
}

/**
 * CSV-parser, der selv opdager om filen bruger semikolon (vores eget format)
 * eller komma (fx genexporteret fra Numbers/Excel). Forstår anførselstegn
 * omkring felter og "" som escaped anførselstegn. Tomme linjer springes over.
 * @param {string} text hele filens indhold
 * @returns {string[][]} én række pr. linje, én streng pr. celle
 */
function parseCSV(text){
    const lines = text.split(/\r?\n/).filter(l => l.trim().length > 0);
    if(lines.length === 0) return [];
    const semicolons = (lines[0].match(/;/g) || []).length;
    const commas = (lines[0].match(/,/g) || []).length;
    const delimiter = semicolons >= commas ? ';' : ',';

    return lines.map(line => {
        const cells = [];
        let cur = '', inQuotes = false;
        for(let i=0;i<line.length;i++){
            const c = line[i];
            if(inQuotes){
                if(c === '"'){
                    if(line[i+1] === '"'){ cur += '"'; i++; }
                    else { inQuotes = false; }
                } else { cur += c; }
            } else {
                if(c === '"'){ inQuotes = true; }
                else if(c === delimiter){ cells.push(cur); cur=''; }
                else { cur += c; }
            }
        }
        cells.push(cur.trim());
        return cells;
    });
}

// ==== Bolig og lån ====

/**
 * Den faste månedlige ydelse på et annuitetslån.
 * @param {number} principal lånets hovedstol i kr.
 * @param {number} annualRate årlig rente som decimaltal, fx 0.04
 * @param {number} years løbetid i år
 * @returns {number} ydelse pr. måned (rente + afdrag), 0 hvis intet lån
 */
function annuityPayment(principal, annualRate, years){
    if(principal <= 0 || years <= 0) return 0;
    const n = Math.round(years * 12);
    const r = annualRate / 12;
    if(r === 0) return principal / n;
    return principal * r / (1 - Math.pow(1 + r, -n));
}

/**
 * Engangsomkostninger ved køb: tinglysning af skøde og pantebreve plus andre
 * omkostninger (advokat/køberrådgiver, tilstandsrapport, lånesagsgebyrer ...).
 * @param {number} price
 * @param {number} realkreditLoan
 * @param {number} bankLoan
 * @param {number} otherCosts
 * @returns {{skoede:number, pant:number, other:number, total:number}}
 */
function purchaseCosts(price, realkreditLoan, bankLoan, otherCosts){
    const skoede = TINGLYSNING.skoedeFast + TINGLYSNING.skoedePct * price;
    const pantFor = loan => loan > 0 ? TINGLYSNING.pantFast + TINGLYSNING.pantPct * loan : 0;
    const pant = pantFor(realkreditLoan) + pantFor(bankLoan);
    const other = otherCosts || 0;
    return { skoede, pant, other, total: skoede + pant + other };
}

/**
 * Fordeler lånet på realkredit (op til 80 % af prisen) og banklån (resten).
 * @param {number} price
 * @param {number} downPayment
 * @returns {{loan:number, realkredit:number, bank:number}}
 */
function loanSplit(price, downPayment){
    const loan = Math.max(0, price - downPayment);
    const realkredit = Math.min(loan, MAX_REALKREDIT * price);
    return { loan, realkredit, bank: loan - realkredit };
}

/**
 * Værdien af rentefradraget for et års renteudgifter (inkl. bidrag).
 * @param {number} annualInterest
 * @param {number} adults antal voksne, der deler lånet (1 eller 2)
 * @returns {number}
 */
function interestDeductionValue(annualInterest, adults){
    if(annualInterest <= 0) return 0;
    const threshold = RENTEFRADRAG.thresholdPerAdult * Math.max(1, adults || 1);
    return Math.min(annualInterest, threshold) * RENTEFRADRAG.lowRate
         + Math.max(0, annualInterest - threshold) * RENTEFRADRAG.highRate;
}

// ==== Hvor meget kan jeg låne? ====

/**
 * Den højeste boligpris, man kan købe, givet tre begrænsninger:
 * 1) udbetaling: opsparingen skal dække omkostningerne og mindst 5 % af prisen,
 * 2) gældsfaktor: samlet gæld efter købet højst `debtFactorLimit` × indkomsten,
 * 3) ydelse: den samlede månedlige ydelse højst `maxMonthlyPayment` (0 = ingen grænse).
 * Hele opsparingen bruges; det, der er tilbage efter omkostninger, er udbetaling.
 * @param {{income:number, savings:number, existingDebt:number, debtFactorLimit:number,
 *   maxMonthlyPayment:number, realkreditRate:number, bidragssats:number, realkreditYears:number,
 *   bankRate:number, bankYears:number, otherCosts:number}} p satser som decimaltal
 * @returns {{maxPrice:number, limits:{downPayment:number, debtFactor:number, payment:number|null},
 *   binding:'downPayment'|'debtFactor'|'payment', details:Object}}
 */
function loanCapacity(p){
    const evaluate = price => {
        // Omkostningerne afhænger af lånene og omvendt - få gennemløb konvergerer.
        let downPayment = p.savings;
        for(let i = 0; i < 25; i++){
            const s = loanSplit(price, Math.max(0, downPayment));
            downPayment = p.savings - purchaseCosts(price, s.realkredit, s.bank, p.otherCosts).total;
        }
        const split = loanSplit(price, Math.max(0, downPayment));
        const costs = purchaseCosts(price, split.realkredit, split.bank, p.otherCosts);
        const realkreditPayment = annuityPayment(split.realkredit, p.realkreditRate, p.realkreditYears);
        const bidrag = split.realkredit * p.bidragssats / 12;
        const bankPayment = annuityPayment(split.bank, p.bankRate, p.bankYears);
        return {
            price, downPayment, ...split, costs,
            realkreditPayment, bidrag, bankPayment,
            monthly: realkreditPayment + bidrag + bankPayment,
            debtFactor: p.income > 0 ? (split.loan + (p.existingDebt || 0)) / p.income : Infinity,
            ltv: price > 0 ? split.loan / price : 0
        };
    };

    const checks = {
        downPayment: price => evaluate(price).downPayment >= MIN_UDBETALING * price - 1e-6,
        debtFactor: price => evaluate(price).debtFactor <= p.debtFactorLimit + 1e-9,
        payment: price => evaluate(price).monthly <= p.maxMonthlyPayment + 1e-6
    };
    // Alle tre er monotone i prisen, så den højeste gyldige pris findes ved halvering.
    const maxBy = ok => {
        if(!ok(0)) return 0;
        let lo = 0, hi = Math.max(1, p.savings / MIN_UDBETALING);
        if(ok(hi)) return hi;
        for(let i = 0; i < 60; i++){
            const mid = (lo + hi) / 2;
            if(ok(mid)) lo = mid; else hi = mid;
        }
        return lo;
    };
    const limits = {
        downPayment: maxBy(checks.downPayment),
        debtFactor: maxBy(checks.debtFactor),
        payment: p.maxMonthlyPayment > 0 ? maxBy(checks.payment) : null
    };
    const binding = Object.keys(limits)
        .filter(k => limits[k] !== null)
        .reduce((a, b) => limits[b] < limits[a] ? b : a);
    const maxPrice = Math.floor(limits[binding] / 1000) * 1000;
    return { maxPrice, limits, binding, details: evaluate(maxPrice) };
}

// ==== Køb eller leje? ====

/**
 * Sammenligner at købe en bolig med at leje og investere forskellen, måned for
 * måned. Begge starter med samme formue: køberens udbetaling + købsomkostninger.
 * Lejeren betaler depositum og investerer resten. Hver måned investerer den af
 * de to, der har de laveste boligudgifter, forskellen. Gevinst ved salg af egen
 * bolig er skattefri (parcelhusreglen); investeringsafkastet angives efter skat.
 *
 * @param {{price:number, downPayment:number, realkreditRate:number, bidragssats:number,
 *   realkreditYears:number, bankRate:number, bankYears:number, propertyTaxYearly:number,
 *   maintenancePct:number, ownerCostsMonthly:number, priceGrowth:number, otherBuyCosts:number,
 *   sellCostsPct:number, rentMonthly:number, rentGrowth:number, depositMonths:number,
 *   investReturn:number, adults:number, years:number}} p satser som decimaltal
 * @returns {{series:{year:number, buyer:number, renter:number, homeValue:number, debt:number}[],
 *   upfront:number, firstYearBuyerMonthly:number, firstYearRentMonthly:number, breakEvenYear:number|null,
 *   final:{buyer:number, renter:number}}}
 */
function simulateBuyVsRent(p){
    const split = loanSplit(p.price, p.downPayment);
    const costs = purchaseCosts(p.price, split.realkredit, split.bank, p.otherBuyCosts);
    const upfront = Math.min(p.downPayment, p.price) + costs.total;
    const deposit = p.rentMonthly * p.depositMonths;

    let rk = split.realkredit, bank = split.bank;
    const rkPay = annuityPayment(rk, p.realkreditRate, p.realkreditYears);
    const bankPay = annuityPayment(bank, p.bankRate, p.bankYears);
    const monthlyFactor = Math.pow(1 + p.investReturn, 1 / 12);

    let buyerInvest = 0;
    let renterInvest = upfront - deposit;
    let rent = p.rentMonthly;
    let homeValue = p.price;
    let propertyTax = p.propertyTaxYearly;
    let firstYearBuyer = 0, firstYearRent = 0;

    const netWorth = () => ({
        buyer: homeValue * (1 - p.sellCostsPct) - rk - bank + buyerInvest,
        renter: renterInvest + deposit
    });
    const series = [{ year: 0, ...netWorth(), homeValue, debt: rk + bank }];

    for(let year = 1; year <= p.years; year++){
        let yearInterest = 0;
        const monthlyCosts = [];
        for(let m = 0; m < 12; m++){
            const rkInterest = rk * p.realkreditRate / 12;
            const bidrag = rk * p.bidragssats / 12;
            const rkPaid = rk > 0 ? Math.min(rkPay, rk + rkInterest) : 0;
            rk = Math.max(0, rk + rkInterest - rkPaid);
            const bankInterest = bank * p.bankRate / 12;
            const bankPaid = bank > 0 ? Math.min(bankPay, bank + bankInterest) : 0;
            bank = Math.max(0, bank + bankInterest - bankPaid);
            yearInterest += rkInterest + bidrag + bankInterest;
            monthlyCosts.push(rkPaid + bidrag + bankPaid
                + propertyTax / 12 + homeValue * p.maintenancePct / 12 + p.ownerCostsMonthly);
        }
        // Rentefradraget modregnes jævnt over året.
        const deductionMonthly = interestDeductionValue(yearInterest, p.adults) / 12;
        for(let m = 0; m < 12; m++){
            const buyerCost = monthlyCosts[m] - deductionMonthly;
            if(year === 1){ firstYearBuyer += buyerCost / 12; firstYearRent += rent / 12; }
            buyerInvest *= monthlyFactor;
            renterInvest *= monthlyFactor;
            const diff = buyerCost - rent;
            if(diff > 0) renterInvest += diff; else buyerInvest -= diff;
        }
        homeValue *= 1 + p.priceGrowth;
        propertyTax *= 1 + p.priceGrowth;
        rent *= 1 + p.rentGrowth;
        series.push({ year, ...netWorth(), homeValue, debt: rk + bank });
    }
    const breakEven = series.find(s => s.year > 0 && s.buyer >= s.renter);
    return {
        series, upfront, costs, split,
        firstYearBuyerMonthly: firstYearBuyer, firstYearRentMonthly: firstYearRent,
        breakEvenYear: breakEven ? breakEven.year : null,
        final: { buyer: series.at(-1).buyer, renter: series.at(-1).renter }
    };
}

// ==== Gældsafvikling ====

const DEBT_MAX_MONTHS = 600;

/**
 * Afvikler flere lån måned for måned. Minimumsydelsen betales på alle lån;
 * ekstrabeløbet - og ydelsen fra lån, der er betalt ud ("sneboldeffekten") -
 * går til ét mållån ad gangen:
 * 'avalanche' (lavine) = højeste rente først, 'snowball' (snebold) = mindste
 * restgæld først, 'minimum' = kun minimumsydelser, ingen overførsel.
 * @param {{name:string, balance:number, rate:number, minPayment:number}[]} debts rente som decimaltal
 * @param {number} extraMonthly
 * @param {'avalanche'|'snowball'|'minimum'} strategy
 * @returns {{feasible:boolean, months:number, totalInterest:number, totalPaid:number,
 *   payoff:{name:string, index:number, month:number}[], balances:number[], interestPaid:number[]}} index = lånets plads blandt lånene med restgæld;
 *   balances[m] = samlet restgæld efter m måneder; interestPaid[m] = rente betalt i alt efter m måneder
 */
function simulateDebtPayoff(debts, extraMonthly, strategy){
    const state = debts
        .filter(d => d.balance > 0)
        .map((d, i) => ({ ...d, index: i, left: d.balance, paidOffMonth: null }));
    const budget = state.reduce((s, d) => s + d.minPayment, 0) + (strategy === 'minimum' ? 0 : Math.max(0, extraMonthly));
    const balances = [state.reduce((s, d) => s + d.left, 0)];
    const interestPaid = [0];
    let totalInterest = 0, totalPaid = 0, month = 0;

    const order = () => {
        const open = state.filter(d => d.left > 0.005);
        if(strategy === 'snowball') return open.sort((a, b) => a.left - b.left || b.rate - a.rate);
        return open.sort((a, b) => b.rate - a.rate || a.left - b.left);
    };

    while(state.some(d => d.left > 0.005) && month < DEBT_MAX_MONTHS){
        month++;
        state.forEach(d => {
            if(d.left <= 0.005) return;
            const interest = d.left * d.rate / 12;
            d.left += interest;
            totalInterest += interest;
        });
        let available = budget;
        state.forEach(d => {
            if(d.left <= 0.005) return;
            const pay = Math.min(d.minPayment, d.left, strategy === 'minimum' ? Infinity : available);
            d.left -= pay; available -= pay; totalPaid += pay;
        });
        if(strategy !== 'minimum'){
            for(const d of order()){
                if(available <= 0) break;
                const pay = Math.min(d.left, available);
                d.left -= pay; available -= pay; totalPaid += pay;
            }
        }
        state.forEach(d => { if(d.left <= 0.005 && d.paidOffMonth === null){ d.left = 0; d.paidOffMonth = month; } });
        balances.push(state.reduce((s, d) => s + d.left, 0));
        interestPaid.push(totalInterest);
    }
    const feasible = state.every(d => d.left <= 0.005);
    return {
        feasible,
        months: feasible ? month : null,
        totalInterest, totalPaid,
        payoff: state.filter(d => d.paidOffMonth !== null)
            .sort((a, b) => a.paidOffMonth - b.paidOffMonth)
            .map(d => ({ name: d.name, index: d.index, month: d.paidOffMonth })),
        balances, interestPaid
    };
}

/**
 * Sammenligner lavine og snebold: er de ens (samme rækkefølge), hvor meget
 * billigere og hurtigere er lavine, og hvornår kommer første lån ud med hver.
 * @param {ReturnType<typeof simulateDebtPayoff>} avalanche
 * @param {ReturnType<typeof simulateDebtPayoff>} snowball
 * @returns {{identical:boolean, interestSaved:number, monthsSaved:number,
 *   firstAvalanche:{name:string, month:number}|null, firstSnowball:{name:string, month:number}|null}|null}
 *   null hvis en af dem aldrig bliver betalt ud; interestSaved > 0 betyder, at lavine er billigst
 */
function compareDebtStrategies(avalanche, snowball){
    if(!avalanche.feasible || !snowball.feasible) return null;
    const interestSaved = snowball.totalInterest - avalanche.totalInterest;
    const monthsSaved = snowball.months - avalanche.months;
    const sameOrder = avalanche.payoff.map(p => p.index).join() === snowball.payoff.map(p => p.index).join();
    return {
        identical: sameOrder && Math.abs(interestSaved) < 1 && monthsSaved === 0,
        interestSaved, monthsSaved,
        firstAvalanche: avalanche.payoff[0] || null,
        firstSnowball: snowball.payoff[0] || null
    };
}

// ==== Pension ====

/**
 * Folkepensionsalderen for et fødselstidspunkt. 67-70 år er vedtaget; højere
 * aldre er Beskæftigelsesministeriets skøn, som endnu ikke er vedtaget.
 * @param {number} birthYear
 * @param {number} [birthMonth] 1-12, bruges kun ved grænserne midt i 1987 og 1996
 * @returns {{age:number, legislated:boolean}}
 */
function folkepensionAge(birthYear, birthMonth = 1){
    const key = birthYear * 12 + (birthMonth - 1);
    const from = (y, m) => y * 12 + (m - 1);
    const table = [
        [from(1996, 7), 74, false], [from(1992, 1), 73.5, false], [from(1987, 7), 73, false],
        [from(1983, 1), 72.5, false], [from(1979, 1), 71.5, false], [from(1975, 1), 71, false],
        [from(1971, 1), 70, true], [from(1967, 1), 69, true], [from(1963, 1), 68, true]
    ];
    const row = table.find(([start]) => key >= start);
    return row ? { age: row[1], legislated: row[2] } : { age: 67, legislated: true };
}

/**
 * Pensionsopsparing frem til pensionsalderen og en jævn månedlig udbetaling
 * bagefter. Afkastet fratrækkes omkostninger og PAL-skat. Udbetalingen er en
 * annuitet over `payoutYears`, hvor restformuen fortsat forrentes.
 * @param {{currentAge:number, retirementAge:number, currentSavings:number, monthlyContribution:number,
 *   annualReturn:number, annualCosts:number, inflation:number, payoutYears:number, payoutTaxRate:number}} p
 *   satser som decimaltal
 * @returns {{netAnnualReturn:number, balanceAtRetirement:number, balanceAtRetirementReal:number,
 *   monthlyPayoutGross:number, monthlyPayoutNet:number, monthlyPayoutNetReal:number,
 *   totalContributions:number, series:{age:number, balance:number, balanceReal:number}[]}}
 */
function simulatePension(p){
    const netAnnualReturn = (p.annualReturn - p.annualCosts) * (1 - PAL_SKAT);
    const monthlyFactor = Math.pow(1 + netAnnualReturn, 1 / 12);
    const yearsToRetirement = Math.max(0, Math.round((p.retirementAge - p.currentAge) * 12) / 12);
    const deflate = (value, years) => value / Math.pow(1 + p.inflation, years);

    let balance = p.currentSavings;
    let totalContributions = 0;
    const series = [{ age: p.currentAge, balance, balanceReal: balance }];
    const accumulationMonths = Math.round(yearsToRetirement * 12);
    for(let m = 1; m <= accumulationMonths; m++){
        balance += p.monthlyContribution;
        totalContributions += p.monthlyContribution;
        balance *= monthlyFactor;
        if(m % 12 === 0 || m === accumulationMonths){
            const years = m / 12;
            series.push({ age: p.currentAge + years, balance, balanceReal: deflate(balance, years) });
        }
    }
    const balanceAtRetirement = balance;
    // Samme effektive månedsrente som i opsparingsfasen, så formuen rammer præcis 0.
    const payoutMonths = Math.round(p.payoutYears * 12);
    const rm = monthlyFactor - 1;
    const monthlyPayoutGross = payoutMonths <= 0 ? 0 : rm === 0 ? balance / payoutMonths : balance * rm / (1 - Math.pow(1 + rm, -payoutMonths));
    for(let m = 1; m <= payoutMonths; m++){
        balance = balance * monthlyFactor - monthlyPayoutGross;
        if(m % 12 === 0){
            const years = yearsToRetirement + m / 12;
            series.push({ age: p.currentAge + years, balance: Math.max(0, balance), balanceReal: deflate(Math.max(0, balance), years) });
        }
    }
    const monthlyPayoutNet = monthlyPayoutGross * (1 - p.payoutTaxRate);
    return {
        netAnnualReturn, balanceAtRetirement,
        balanceAtRetirementReal: deflate(balanceAtRetirement, yearsToRetirement),
        monthlyPayoutGross, monthlyPayoutNet,
        monthlyPayoutNetReal: deflate(monthlyPayoutNet, yearsToRetirement),
        totalContributions, series
    };
}

// ==== Backup, nødopsparing og faktisk afkast ====

const DAY_MS = 24 * 60 * 60 * 1000;
const BACKUP_REMIND_AFTER_DAYS = 30;
const BACKUP_FIRST_REMIND_AFTER_DAYS = 7;
// I en Safari-fane på iPhone og iPad: Safari sletter selv data fra sider, man ikke har brugt
// i 7 dage (Intelligent Tracking Prevention). Apps på hjemmeskærmen er undtaget.
const BACKUP_REMIND_SAFARI_DAYS = 7;

/**
 * iPhone eller iPad? En iPad, der beder om computerudgaven af siden, kalder sig "MacIntel", men har touch.
 * @param {{userAgent:string, platform?:string, maxTouchPoints?:number}} env fra navigator
 * @returns {boolean}
 */
function isIOSDevice(env){
    return /iphone|ipad|ipod/i.test(env.userAgent) || (env.platform === 'MacIntel' && env.maxTouchPoints > 1);
}

/**
 * Kører siden i Safari i en almindelig fane på iPhone eller iPad (ikke fra hjemmeskærmen)?
 * Det er dér, Safari kan slette sidens data efter 7 dage uden brug. Chrome, Firefox, Edge og
 * Google-appen på iOS har deres egne regler og tæller ikke med.
 * @param {{userAgent:string, platform?:string, maxTouchPoints?:number, standalone?:boolean}} env
 *   standalone = siden kører som app fra hjemmeskærmen
 * @returns {boolean}
 */
function isIOSSafariTab(env){
    return isIOSDevice(env) && !env.standalone && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(env.userAgent);
}

/**
 * Antal dage efter seneste backup, før der mindes om en ny.
 * @param {boolean} safariTab se isIOSSafariTab
 */
function backupRemindDays(safariTab){
    return safariTab ? BACKUP_REMIND_SAFARI_DAYS : BACKUP_REMIND_AFTER_DAYS;
}

/**
 * Skal browseren bedes om at passe ekstra godt på sidens data (navigator.storage.persist())?
 * Én gang, og igen kun hvis den sagde nej i en browserfane, og siden nu kører som installeret
 * app: dér siger Safari og Chrome typisk ja.
 * @param {{granted:boolean, installed:boolean}|null} saved svaret sidst (null = aldrig spurgt)
 * @param {boolean} installed kører siden som installeret app nu?
 */
function shouldRequestPersist(saved, installed){
    if(!saved) return true;
    return !saved.granted && installed && !saved.installed;
}

/**
 * Skal brugeren mindes om at tage backup? Kun hvis der er data at miste, og
 * enten er seneste backup over 30 dage gammel (7 i en Safari-fane på iPhone og iPad),
 * eller der aldrig er taget en og dataene er over 7 dage gamle. En udsættelse
 * ("påmind mig senere") respekteres.
 * @param {{hasData:boolean, now:number, lastBackupAt:number|null, firstDataAt:number|null, snoozedUntil:number|null, remindAfterDays?:number}} s tidspunkter i ms
 * @returns {{due:boolean, daysSinceBackup:number|null}}
 */
function backupReminderDue(s){
    const daysSinceBackup = s.lastBackupAt ? Math.floor((s.now - s.lastBackupAt) / DAY_MS) : null;
    if(!s.hasData || (s.snoozedUntil && s.now < s.snoozedUntil)) return {due:false, daysSinceBackup};
    if(daysSinceBackup !== null) return {due: daysSinceBackup >= (s.remindAfterDays ?? BACKUP_REMIND_AFTER_DAYS), daysSinceBackup};
    const dataAge = s.firstDataAt ? (s.now - s.firstDataAt) / DAY_MS : 0;
    return {due: dataAge >= BACKUP_FIRST_REMIND_AFTER_DAYS, daysSinceBackup};
}

/**
 * Har en backupfil alle brugerens data, som de ser ud på enheden efter en hentning?
 * Så tæller hentningen som en backup (fx når tallene tastes på computeren og
 * hentes på telefonen). Dele, brugeren aldrig selv har ændret på enheden (intet
 * tidsstempel - fx standardværdier), tæller ikke med. Historikker er dækket, når
 * hvert datapunkt på enheden findes uændret i filen (lister med id, fx udgifterne:
 * hver post med samme id).
 * @param {{result:Object<string, *>, incoming:Object<string, *>, localTimes:Object<string, number>, keys:string[], historyKeys?:string[], idKeys?:string[]}} s
 *   result = enhedens data efter hentningen, localTimes = ændringstidspunkter fra før
 * @returns {boolean}
 */
function fileCoversLocalData({result, incoming, localTimes, keys, historyKeys = [], idKeys = []}){
    return keys.every(key => {
        const mine = result[key];
        if(mine === undefined || mine === null || !localTimes[key]) return true;
        const theirs = incoming[key];
        if(theirs === undefined || theirs === null) return false;
        const by = idKeys.includes(key) ? 'id' : historyKeys.includes(key) ? 'date' : null;
        if(by && Array.isArray(mine) && Array.isArray(theirs)){
            const inFile = new Map(theirs.map(h => [h[by], JSON.stringify(h)]));
            return mine.every(h => inFile.get(h[by]) === JSON.stringify(h));
        }
        return JSON.stringify(mine) === JSON.stringify(theirs);
    });
}

/**
 * Skal siden minde om at gemme månedens tal? Påmindelsen gælder en måned fra
 * dens sidste tre dage til og med den 10. i næste måned, og kun hvis der ikke
 * er gemt noget i månedens sidste uge eller senere. Nye brugere (uden gemte
 * tal) springes over. Har man trykket "Ikke nu" i dag, venter påmindelsen til i morgen.
 * @param {{today:string, latestSaved:string|null, snoozedOn?:string|null, enabled?:boolean}} s ISO-datoer;
 *   snoozedOn = dagen, man sidst trykkede "Ikke nu"
 * @returns {{due:boolean, snoozed:boolean, month:string|null, suggestedDate:string|null}} due = vis påmindelsen nu;
 *   snoozed = den mangler, men er udsat til i morgen; month = den måned, der mangler tal for;
 *   suggestedDate = månedens sidste dag (eller i dag, hvis den ikke er nået endnu)
 */
function monthlyStatusReminder({today, latestSaved, snoozedOn = null, enabled = true}){
    const none = {due:false, snoozed:false, month:null, suggestedDate:null};
    const [y, m, d] = today.split('-').map(Number);
    const daysIn = (yy, mm) => new Date(Date.UTC(yy, mm, 0)).getUTCDate();
    const pad = n => String(n).padStart(2, '0');
    let ty = y, tm = m;
    if(d < daysIn(y, m) - 2){
        if(d > 10) return none;
        tm = m - 1;
        if(tm === 0){ tm = 12; ty = y - 1; }
    }
    const month = `${ty}-${pad(tm)}`;
    const last = daysIn(ty, tm);
    const lastDay = `${month}-${pad(last)}`;
    const lastWeekStart = `${month}-${pad(last - 6)}`;
    const suggestedDate = lastDay < today ? lastDay : today;
    if(!enabled || !latestSaved) return {due:false, snoozed:false, month, suggestedDate};
    const pending = latestSaved < lastWeekStart;
    const snoozed = pending && snoozedOn === today;
    return {due: pending && !snoozed, snoozed, month, suggestedDate};
}

/**
 * En kalenderfil (.ics) med en gentagen påmindelse om månedsstatus: den sidste dag i
 * hver måned kl. 19, med en alarm på tidspunktet. Tiden er "flydende" (uden tidszone),
 * så den følger telefonens egen tid. Samme UID, så en ny import erstatter den gamle.
 * @param {{today:string, now:Date, url:string}} s today = ISO-dato; now giver DTSTAMP
 * @returns {string} filens indhold med CRLF-linjeskift
 */
function monthlyReminderIcs({today, now, url}){
    const [y, m] = today.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const start = `${y}${String(m).padStart(2, '0')}${String(last).padStart(2, '0')}`;
    const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    const escape = t => t.replace(/[\;,]/g, c => '\\' + c);
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Økonomis//Månedsstatus//DA', 'CALSCALE:GREGORIAN',
        'BEGIN:VEVENT', 'UID:maanedsstatus@okonomis', `DTSTAMP:${stamp}`,
        `DTSTART:${start}T190000`, `DTEND:${start}T191500`, 'RRULE:FREQ=MONTHLY;BYMONTHDAY=-1',
        `SUMMARY:${escape('Gem din månedsstatus i Økonomis')}`,
        `DESCRIPTION:${escape('Skriv månedens tal ind, så din formue- og porteføljehistorik bliver ved med at være komplet: ' + url)}`,
        `URL:${url}`,
        'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Gem din månedsstatus', 'TRIGGER:PT0M', 'END:VALARM',
        'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
}

// ==== Kalenderpåmindelser i "Næste skridt" ====
// Datoerne for årsopgørelsen og forskudsopgørelsen skifter fra år til år, og Skattestyrelsen
// melder dem ud på skat.dk ("Relevante datoer for årsopgørelsen"). Står et år ikke i
// TAX_DATES, bruges de sædvanlige datoer; de er sat lidt sent, så appen hellere siger det
// et par dage efter end før. Nøglen er det år, datoerne ligger i.
const TAX_DATES_USUAL = { annualReady: '03-25', annualDeadline: '05-01', preliminaryReady: '11-24' };
const TAX_DATES = {
    // Årsopgørelsen for 2025 kom 23. marts 2026, og fristen blev rykket fra 1. maj til 20. maj.
    // Forskudsopgørelsen for 2027 åbnede 24. november 2026.
    2026: { annualReady: '03-23', annualDeadline: '05-20', preliminaryReady: '11-24' }
};
// Så mange dage før fristen skifter "Årsopgørelsen er klar" til en påmindelse om fristen.
const ANNUAL_DEADLINE_WARN_DAYS = 14;

/**
 * Et års datoer for årsopgørelsen og forskudsopgørelsen som ISO-datoer.
 * @param {number} year det år, datoerne ligger i (årsopgørelsen for året før, forskud for året efter)
 * @returns {{annualReady:string, annualDeadline:string, preliminaryReady:string}}
 */
function taxDates(year){
    const days = {...TAX_DATES_USUAL, ...(TAX_DATES[year] || {})};
    return Object.fromEntries(Object.entries(days).map(([k, md]) => [k, `${year}-${md}`]));
}

/**
 * De påmindelser om skat og pension, der er aktuelle på en dato, i den rækkefølge de vises.
 * Hver har en nøgle med året, så × skjuler den resten af året, og den kommer igen næste år.
 * - realize (december): grænsen for aktieindkomst til lav sats. Kun med aktier, kun når satserne
 *   er årets (taxYear), og ikke når Skattegrænse viser, at der ingen plads er tilbage.
 * - pension (december): private indbetalinger tæller i det år, de bogføres. Kun med pension.
 * - preliminary: forskudsopgørelsen for næste år, fra den åbner til nytår.
 * - newRules (januar): årets nye grænser - kun når satserne i calc.js er for det nye år.
 * - annual: årsopgørelsen for sidste år, fra den er klar til to uger før fristen.
 * - annualDeadline: de sidste to uger til og med fristen.
 * De tre om skat.dk gælder alle, men kun når man er i gang med appen (engaged).
 * @param {{today:string, taxYear:number, stocks?:boolean, pension?:boolean, engaged?:boolean, taxRoom?:number|null}} s
 *   today = ISO-dato; taxYear = året for satserne i calc.js (TAX_YEAR); taxRoom = plads til lav
 *   sats ifølge Skattegrænse, null = ingen tal
 * @returns {{id:string, key:string, year:number, forYear?:number, deadline?:string, daysLeft?:number}[]}
 */
function calendarReminders({today, taxYear, stocks = false, pension = false, engaged = false, taxRoom = null}){
    const year = Number(today.slice(0, 4));
    const dates = taxDates(year);
    const list = [];
    const add = (id, extra = {}) => list.push({id, key: `cal:${id}:${year}`, year, ...extra});
    const december = today >= `${year}-12-01`;
    if(december && stocks && taxYear === year && taxRoom !== 0) add('realize');
    if(december && pension) add('pension');
    if(engaged && today >= dates.preliminaryReady) add('preliminary', {forYear: year + 1});
    if(today <= `${year}-01-31` && taxYear === year && (stocks || pension)) add('newRules');
    const deadline = dates.annualDeadline;
    const daysLeft = Math.round((Date.parse(deadline + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / DAY_MS);
    if(engaged && today >= dates.annualReady && daysLeft > ANNUAL_DEADLINE_WARN_DAYS) add('annual', {forYear: year - 1, deadline});
    else if(engaged && daysLeft >= 0 && daysLeft <= ANNUAL_DEADLINE_WARN_DAYS) add('annualDeadline', {forYear: year - 1, deadline, daysLeft});
    return list;
}

/**
 * Hvor mange måneders udgifter kontanterne dækker.
 * @param {number} cash
 * @param {number} monthlyExpenses
 * @returns {number|null} null hvis udgifterne er ukendte
 */
function emergencyFundMonths(cash, monthlyExpenses){
    if(!(monthlyExpenses > 0)) return null;
    return Math.max(0, cash) / monthlyExpenses;
}

/**
 * Årlig intern rente (XIRR) for en række ind- og udbetalinger på datoer.
 * Negativ = penge ind i investeringen, positiv = penge ud (eller slutværdien).
 * @param {{date:string, amount:number}[]} flows ISO-datoer
 * @returns {number|null} fx 0.07 for 7 % om året; null hvis den ikke kan bestemmes
 */
function xirr(flows){
    if(flows.length < 2 || !flows.some(f => f.amount < 0) || !flows.some(f => f.amount > 0)) return null;
    const t0 = Date.parse(flows[0].date + 'T00:00:00Z');
    const years = flows.map(f => (Date.parse(f.date + 'T00:00:00Z') - t0) / (365 * DAY_MS));
    const npv = r => flows.reduce((sum, f, i) => sum + f.amount / Math.pow(1 + r, years[i]), 0);
    let lo = -0.9999, hi = 1;
    while(npv(lo) * npv(hi) > 0 && hi < 1e6) hi *= 2;
    if(npv(lo) * npv(hi) > 0) return null;
    for(let i = 0; i < 200; i++){
        const mid = (lo + hi) / 2;
        if(npv(lo) * npv(mid) <= 0) hi = mid; else lo = mid;
    }
    return (lo + hi) / 2;
}

/**
 * Pengestrømmene til XIRR fra porteføljehistorikken: startværdien som et
 * indskud på første dato, hver periodes indskud/udbetaling, og slutværdien.
 * Udbytte, der bliver i depotet, indgår i værdien.
 * @param {{date:string, portfolioValue:number, deposit:number}[]} history sorteret efter dato
 * @returns {{date:string, amount:number}[]}
 */
function portfolioCashFlows(history){
    if(history.length < 2) return [];
    const flows = [{date: history[0].date, amount: -(history[0].portfolioValue || 0)}];
    history.slice(1).forEach(h => { if(h.deposit) flows.push({date: h.date, amount: -h.deposit}); });
    flows.push({date: history.at(-1).date, amount: history.at(-1).portfolioValue || 0});
    return flows;
}

// ==== Månedsoverblik ====

/**
 * Start- og slutpunkt for en måned eller et helt år i en historik. Slut er periodens
 * seneste punkt, start det seneste punkt før perioden. Er der intet før perioden,
 * regnes et helt år fra årets første punkt, mens en måned så intet startpunkt har.
 * @param {{date:string}[]} history
 * @param {number} year fx 2026
 * @param {number|null} month 1-12, eller null for hele året
 * @returns {{start:object|null, end:object}|null} null, hvis perioden intet punkt har
 */
function periodBounds(history, year, month){
    const sorted = history.slice().sort((a, b) => a.date.localeCompare(b.date));
    const prefix = month ? `${year}-${String(month).padStart(2, '0')}` : `${year}-`;
    const inPeriod = sorted.filter(h => h.date.startsWith(prefix));
    if(!inPeriod.length) return null;
    const end = inPeriod.at(-1);
    const before = sorted.filter(h => h.date < (month ? `${prefix}-01` : `${year}-01-01`)).at(-1);
    if(before) return {start: before, end};
    return {start: !month && inPeriod[0] !== end ? inPeriod[0] : null, end};
}

/**
 * Ændringen i hvert felt fra periodens start til slut.
 * @param {{start:object|null, end:object}} bounds fra periodBounds
 * @param {string[]} keys fx ['value', 'netCatPension']
 * @returns {{key:string, start:number|null, end:number, change:number|null, pct:number|null}[]}
 *   pct i forhold til startværdien (null uden startpunkt eller med en start på 0)
 */
function periodRows(bounds, keys){
    return keys.map(key => {
        const end = bounds.end[key] || 0;
        if(!bounds.start) return {key, start: null, end, change: null, pct: null};
        const start = bounds.start[key] || 0, change = end - start;
        return {key, start, end, change, pct: start !== 0 ? change / Math.abs(start) : null};
    });
}

/**
 * Porteføljens afkast i en måned eller et år: ændringen i værdi minus egne indskud
 * (indskud gør porteføljen større uden at være afkast). Procenten regnes af
 * startværdien plus halvdelen af indskuddene, som har været der halvdelen af tiden.
 * @param {{date:string, portfolioValue:number, deposit?:number, dividend?:number}[]} history
 * @param {number} year
 * @param {number|null} month
 * @returns {{startDate:string, endDate:string, start:number, end:number, change:number,
 *   flows:number, dividends:number, gain:number, pct:number|null}|null} null uden to punkter
 */
function periodReturn(history, year, month){
    const bounds = periodBounds(history, year, month);
    if(!bounds || !bounds.start) return null;
    const {start: s, end: e} = bounds;
    const between = history.filter(h => h.date > s.date && h.date <= e.date);
    const flows = between.reduce((sum, h) => sum + (h.deposit || 0), 0);
    const dividends = between.reduce((sum, h) => sum + (h.dividend || 0), 0);
    const start = s.portfolioValue || 0, end = e.portfolioValue || 0;
    const gain = end - start - flows, base = start + flows / 2;
    return {startDate: s.date, endDate: e.date, start, end, change: end - start, flows, dividends, gain,
        pct: base > 0 ? gain / base : null};
}

/**
 * Opsparing og afkast: hvor meget af nettoformuens ændring i en måned eller et år, der er
 * porteføljens afkast (markedet: værdien minus egne indskud, se periodReturn), og hvor meget
 * der er resten - det, man har sparet op, afdrag på gæld og ændringer i pension, bolig og andet.
 * Regnes kun, når porteføljen har punkter på samme datoer som formuens start og slut (som når
 * begge gemmes med en månedsstatus), så de to dele dækker præcis samme periode.
 * @param {{date:string, value:number}[]} nwHistory
 * @param {{date:string, portfolioValue:number, deposit?:number}[]} ptHistory
 * @param {number} year
 * @param {number|null} month null = hele året
 * @returns {{from:string, to:string, change:number, returns:number, savings:number}|null}
 */
function savingsVsReturns(nwHistory, ptHistory, year, month){
    const bounds = periodBounds(nwHistory, year, month);
    if(!bounds || !bounds.start) return null;
    const ret = periodReturn(ptHistory, year, month);
    if(!ret || ret.startDate !== bounds.start.date || ret.endDate !== bounds.end.date) return null;
    const change = (bounds.end.value || 0) - (bounds.start.value || 0);
    return {from: bounds.start.date, to: bounds.end.date, change, returns: ret.gain, savings: change - ret.gain};
}

/**
 * Hele måneder mellem to ISO-datoer, fx 31. jul. → 30. sep. = 2.
 * @param {string} fromIso
 * @param {string} toIso
 * @returns {number}
 */
function monthSpan(fromIso, toIso){
    return (Number(toIso.slice(0, 4)) - Number(fromIso.slice(0, 4))) * 12 + Number(toIso.slice(5, 7)) - Number(fromIso.slice(5, 7));
}

/**
 * "Dit år i tal": årets udvikling i nettoformuen fra månedsstatus til månedsstatus, den
 * bedste og den værste måned, og porteføljens afkast. Året regnes som i Månedsoverblik:
 * fra den seneste status før 1. januar (ellers årets første) til årets seneste.
 * Mangler der en status, dækker et skridt flere måneder (months > 1).
 * @param {{date:string, value:number}[]} nwHistory
 * @param {{date:string, portfolioValue:number}[]} ptHistory
 * @param {number} year
 * @returns {{year:number, from:string, to:string, statuses:number, change:number, pct:number|null,
 *   steps:number, ups:number, best:object|null, worst:object|null, portfolio:object|null}|null}
 *   null med under to datapunkter; best/worst = {from, to, change, pct, months}; worst er null med kun ét skridt
 */
function yearInNumbers(nwHistory, ptHistory, year){
    const bounds = periodBounds(nwHistory, year, null);
    if(!bounds || !bounds.start) return null;
    const [row] = periodRows(bounds, ['value']);
    const steps = periodChanges(nwHistory, h => h.value)
        .filter(c => c.from >= bounds.start.date && c.to <= bounds.end.date)
        .map(c => ({from: c.from, to: c.to, change: c.change, pct: c.pct, months: Math.max(1, monthSpan(c.from, c.to))}));
    const byChange = steps.slice().sort((a, b) => b.change - a.change);
    return {year, from: bounds.start.date, to: bounds.end.date,
        statuses: nwHistory.filter(h => h.date.startsWith(`${year}-`)).length,
        change: row.change, pct: row.pct, steps: steps.length, ups: steps.filter(c => c.change > 0).length,
        best: byChange[0] || null, worst: byChange.length > 1 ? byChange.at(-1) : null,
        portfolio: periodReturn(ptHistory, year, null)};
}

/**
 * Tal i en månedsstatus, der ligner en tastefejl: et beløb, der er blevet mindst 5 gange
 * større eller mindre end sidst (og mindst 10.000 kr. forskelligt), eller som er faldet til
 * 0 fra mindst 10.000 kr. Ligger forholdet tæt på 10, 100 eller 1.000, er det sandsynligvis
 * et nul for meget eller for lidt. En ny konto (fra 0) og små beløb tæller ikke.
 * @param {Object<string, number>} before de seneste tal
 * @param {Object<string, number>} after de nye tal
 * @param {string[]} keys felterne, der skal tjekkes
 * @returns {{key:string, from:number, to:number, kind:'zeros'|'jump'|'empty', zeros?:number, factor?:number}[]}
 *   zeros: +1 = et nul for meget, −1 = et nul for lidt (osv.); factor: hvor mange gange større (>1) eller mindre (<1)
 */
function suspiciousAmounts(before, after, keys){
    const out = [];
    keys.forEach(key => {
        const from = Math.abs(before[key] || 0), to = Math.abs(after[key] || 0);
        if(from === 0) return;
        if(to === 0){
            if(from >= 10000) out.push({key, from, to, kind: 'empty'});
            return;
        }
        if(Math.abs(to - from) < 10000) return;
        const factor = to / from;
        if(factor < 5 && factor > 1 / 5) return;
        const zeros = Math.round(Math.log10(factor));
        // Tæt på 10, 100 eller 1.000 gange (inden for 15 %): et nul for meget eller for lidt.
        if(zeros !== 0 && Math.abs(factor / 10 ** zeros - 1) <= 0.15) out.push({key, from, to, kind: 'zeros', zeros});
        else out.push({key, from, to, kind: 'jump', factor});
    });
    return out;
}

const NOTE_MAX_LENGTH = 60;

/**
 * En note til en månedsstatus ("Bonus", "Købte bil"): mellemrum ryddet op og højst
 * NOTE_MAX_LENGTH tegn, så den kan stå ved et punkt på grafen.
 * @param {*} text
 * @returns {string} tom, hvis der ingen note er
 */
function cleanNote(text){
    return String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX_LENGTH).trim();
}

/**
 * Den korte opsummering efter en gemt månedsstatus: ændringen i nettoformuen siden forrige
 * status, hvor den ligger blandt årets måneder (rangeret som "bedste måned" i Månedsoverblik:
 * efter ændringen i kroner), og hvor mange måneder i træk der er gemt en status.
 * @param {{date:string, value:number}[]} history nettoformuehistorikken med den gemte status
 * @param {string} date den gemte dato (ISO)
 * @returns {{first:boolean, change:number, from:string|null, months:number, rank:number|null, of:number, streak:number}|null}
 *   first = den første status nogensinde; rank = 1 for årets største stigning (null, hvis first);
 *   of = antal skridt i året; streak = måneder i træk med en status, til og med denne. null, hvis datoen mangler.
 */
function monthlyStatusSummary(history, date){
    const sorted = history.slice().sort((a, b) => a.date.localeCompare(b.date));
    const i = sorted.findIndex(h => h.date === date);
    if(i < 0) return null;
    // Måneder i træk: gå bagud, så længe der højst er én måned mellem to statusser.
    let streak = 1;
    for(let k = i; k > 0; k--){
        const gap = monthSpan(sorted[k - 1].date, sorted[k].date);
        if(gap > 1) break;
        if(gap === 1) streak++;
    }
    if(i === 0) return {first: true, change: 0, from: null, months: 0, rank: null, of: 0, streak};
    const prev = sorted[i - 1];
    const change = (sorted[i].value || 0) - (prev.value || 0);
    const year = date.slice(0, 4);
    const steps = periodChanges(sorted, h => h.value).filter(c => c.to.startsWith(year + '-'));
    return {first: false, change, from: prev.date, months: Math.max(1, monthSpan(prev.date, date)),
        rank: 1 + steps.filter(c => c.change > change).length, of: steps.length, streak};
}

/**
 * "Dit år i farver": én firkant pr. måned med ændringen i nettoformuen - som i Månedsoverblik,
 * fra den seneste status før måneden til månedens seneste. Farvens styrke (1-4) er ændringen i
 * forhold til årets største ændring.
 * @param {{date:string, value:number}[]} history
 * @param {number} year
 * @param {string} today ISO-dato (måneder efter den er "future")
 * @returns {{month:number, state:'up'|'down'|'flat'|'first'|'none'|'future', change:number|null, level:number, months:number}[]}
 *   first = årets/historikkens første status (intet at sammenligne med); none = ingen status i måneden;
 *   months = hvor mange måneder ændringen dækker (2, hvis der mangler en status før)
 */
function yearColors(history, year, today){
    const [ty, tm] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
    const cells = Array.from({length: 12}, (_, i) => {
        const month = i + 1;
        const bounds = periodBounds(history, year, month);
        if(!bounds){
            const future = year > ty || (year === ty && month > tm);
            return {month, state: future ? 'future' : 'none', change: null, level: 0, months: 0};
        }
        const [row] = periodRows(bounds, ['value']);
        if(row.change === null) return {month, state: 'first', change: null, level: 0, months: 0};
        const state = row.change > 0 ? 'up' : row.change < 0 ? 'down' : 'flat';
        return {month, state, change: row.change, level: 0, months: Math.max(1, monthSpan(bounds.start.date, bounds.end.date))};
    });
    const max = Math.max(0, ...cells.map(c => Math.abs(c.change || 0)));
    cells.forEach(c => { if(c.change) c.level = Math.max(1, Math.ceil(4 * Math.abs(c.change) / max)); });
    return cells;
}

/**
 * De år og måneder, der har mindst ét punkt - til vælgerne i Månedsoverblik.
 * @param {{date:string}[]} history
 * @returns {{years:number[], months:Object<number, number[]>}} nyeste år først, måneder i rækkefølge
 */
function periodOptions(history){
    const months = {};
    history.forEach(h => {
        const y = Number(h.date.slice(0, 4)), m = Number(h.date.slice(5, 7));
        (months[y] ||= new Set()).add(m);
    });
    const years = Object.keys(months).map(Number).sort((a, b) => b - a);
    return {years, months: Object.fromEntries(years.map(y => [y, [...months[y]].sort((a, b) => a - b)]))};
}

/**
 * Forrige eller næste periode i Månedsoverblik (stryg eller ←/→): næste måned med en status -
 * også på tværs af år - eller, når hele året er valgt, næste år med data.
 * @param {{years:number[], months:Object<number, number[]>}} options fra periodOptions
 * @param {number} year
 * @param {number|null} month 1-12, eller null for hele året
 * @param {1|-1} dir 1 = næste (senere), -1 = forrige
 * @returns {{year:number, month:number|null}|null} null, hvis der ikke er mere i den retning
 */
function adjacentPeriod(options, year, month, dir){
    if(!month){
        const years = options.years.slice().sort((a, b) => a - b);
        const next = years[years.indexOf(year) + dir];
        return next === undefined || !years.includes(year) ? null : {year: next, month: null};
    }
    const all = options.years.slice().sort((a, b) => a - b).flatMap(y => (options.months[y] || []).map(m => ({year: y, month: m})));
    const i = all.findIndex(p => p.year === year && p.month === month);
    return i < 0 ? null : all[i + dir] || null;
}

// ==== Skattegrænse (aktieindkomst) ====

/**
 * Hvor tæt årets aktieindkomst er på grænsen, hvor skatten stiger fra 27 % til 42 %.
 * Forenklet: realiserede gevinster minus tab, plus udbytte og lagerbeskattet gevinst;
 * udbytteskat, der allerede er trukket, modregnes først i årsopgørelsen.
 * @param {{realizedGains?:number, realizedLosses?:number, dividends?:number, lagerGains?:number, married?:boolean}} s
 *   married = dobbelt grænse (ægtefællen bruger ikke sin del)
 * @returns {{amount:number, limit:number, room:number, above:number, pct:number, tax:number, loss:number}}
 *   loss = et negativt beløb, der kan fremføres til et senere år
 */
function taxLimitStatus({realizedGains = 0, realizedLosses = 0, dividends = 0, lagerGains = 0, married = false}){
    const limit = married ? TAX_LIMIT_27 * 2 : TAX_LIMIT_27;
    const amount = realizedGains - realizedLosses + dividends + lagerGains;
    const taxable = Math.max(0, amount);
    const low = Math.min(taxable, limit), above = taxable - low;
    return {amount, limit, room: Math.max(0, limit - taxable), above, pct: taxable / limit,
        tax: low * AKT_TAX_LOW + above * AKT_TAX_HIGH, loss: amount < 0 ? -amount : 0};
}

// ==== Nøgletal på Oversigt ====

/**
 * Porteføljetrackerens samlede tal, som på dens egne kort: værdien, hvad der er
 * investeret (nettokøb), afkastet (værdi minus egne indskud) og udbytte i alt.
 * @param {{date:string, portfolioValue:number, deposit?:number, traded?:number, dividend?:number}[]} history
 * @param {number} [year] giver også årets udbytte
 * @returns {{date:string, value:number, invested:number, deposits:number, gain:number,
 *   gainPct:number|null, dividends:number, dividendsThisYear:number}|null} null uden datapunkter;
 *   gainPct = afkast i forhold til indskuddene
 */
function portfolioTotals(history, year){
    if(!history.length) return null;
    const sorted = history.slice().sort((a, b) => a.date.localeCompare(b.date));
    const sum = (key, rows = sorted) => rows.reduce((s, h) => s + (h[key] || 0), 0);
    const last = sorted.at(-1), deposits = sum('deposit');
    const gain = (last.portfolioValue || 0) - deposits;
    return {date: last.date, value: last.portfolioValue || 0, invested: sum('traded'), deposits, gain,
        gainPct: deposits > 0 ? gain / deposits : null, dividends: sum('dividend'),
        dividendsThisYear: year ? sum('dividend', sorted.filter(h => h.date.startsWith(`${year}-`))) : 0};
}

/**
 * Hvor langt man er mod FIRE (økonomisk uafhængighed) efter 4 %-reglen: FIRE-tallet
 * er det årlige forbrug divideret med udtræksraten (25 × årligt forbrug ved 4 %),
 * som i FIRE-beregneren.
 * @param {{wealth:number, monthlyExpenses:number, withdrawalRate?:number}} s
 *   wealth = den formue, der tæller (likvid formue); monthlyExpenses = budgettet uden opsparing
 * @returns {{target:number, pct:number, remaining:number, reached:boolean}|null} null uden forbrug
 */
function fireProgress({wealth, monthlyExpenses, withdrawalRate = 0.04}){
    if(!(monthlyExpenses > 0)) return null;
    const target = monthlyExpenses * 12 / withdrawalRate;
    const pct = Math.max(0, wealth) / target;
    return {target, pct, remaining: Math.max(0, target - wealth), reached: wealth >= target};
}

/**
 * Ændringen i et felt over det seneste år (højst 12 måneder tilbage fra seneste
 * datapunkt; er der mindre data, fra det første).
 * @param {{date:string}[]} history
 * @param {string} key fx 'value'
 * @returns {{from:string, to:string, change:number, pct:number|null, fullYear:boolean}|null} null ved under to punkter
 */
function recentChange(history, key){
    const sorted = history.slice().sort((a, b) => a.date.localeCompare(b.date));
    if(sorted.length < 2) return null;
    const last = sorted.at(-1), lastTime = Date.parse(last.date);
    const first = sorted.find(h => lastTime - Date.parse(h.date) <= 366 * DAY_MS);
    if(first === last) return null;
    const start = first[key] || 0, change = (last[key] || 0) - start;
    return {from: first.date, to: last.date, change, pct: start !== 0 ? change / Math.abs(start) : null,
        fullYear: lastTime - Date.parse(first.date) >= 330 * DAY_MS};
}

// ==== Mål i Formue ====

/**
 * Gennemsnitlig ændring pr. måned i et felt over den seneste periode (højst 12
 * måneder tilbage fra seneste datapunkt), ud fra historikken.
 * @param {{date:string}[]} history sorteret efter dato
 * @param {string} key fx 'value' (nettoformue) eller 'netCatAktier'
 * @returns {number|null} null ved under to punkter eller under en måneds spænd
 */
function monthlyTrend(history, key){
    if(history.length < 2) return null;
    const last = history.at(-1);
    const lastTime = Date.parse(last.date + 'T00:00:00Z');
    const window = history.filter(h => lastTime - Date.parse(h.date + 'T00:00:00Z') <= 366 * DAY_MS);
    const first = window[0];
    const months = (lastTime - Date.parse(first.date + 'T00:00:00Z')) / (DAY_MS * 30.44);
    if(months < 1) return null;
    return ((last[key] || 0) - (first[key] || 0)) / months;
}

/**
 * Fremdrift mod et mål: hvor langt man er, hvad der mangler, hvad der skal
 * spares op pr. måned for at nå fristen, og om det nuværende tempo rækker.
 * @param {{target:number, current:number, deadline?:string|null, today:string, trend?:number|null}} g datoer som ISO
 * @returns {{pct:number, remaining:number, reached:boolean, monthsLeft:number|null, neededPerMonth:number|null,
 *   monthsAtTrend:number|null, onTrack:boolean|null}}
 */
function goalProgress(g){
    const remaining = Math.max(0, g.target - g.current);
    const reached = g.current >= g.target;
    const pct = g.target > 0 ? Math.max(0, Math.min(1, g.current / g.target)) : 0;
    const monthsLeft = g.deadline
        ? Math.max(0, (Date.parse(g.deadline + 'T00:00:00Z') - Date.parse(g.today + 'T00:00:00Z')) / (DAY_MS * 30.44))
        : null;
    const neededPerMonth = !reached && monthsLeft !== null && monthsLeft > 0 ? remaining / monthsLeft : null;
    const trend = g.trend ?? null;
    const monthsAtTrend = !reached && trend !== null && trend > 0 ? remaining / trend : null;
    let onTrack = null;
    if(reached) onTrack = true;
    else if(monthsLeft !== null && trend !== null) onTrack = monthsLeft > 0 && trend >= neededPerMonth;
    return { pct, remaining, reached, monthsLeft, neededPerMonth, monthsAtTrend, onTrack };
}

/**
 * Felterne, den guidede månedsstatus spørger om. En saldo, der var 0 sidst (og stadig er 0),
 * springes over - fx fysiske kontanter eller friværdi, hvis man ingen har. Handler, indskud og
 * udbytte springes over, når der hverken sidst eller nu er et aktiedepot. Uden en tidligere
 * status spørges der om alt.
 * @param {{key:string, flow?:boolean}[]} fields alle felter i skemaets rækkefølge
 * @param {Object<string, number>} last tallene fra sidst
 * @param {Object<string, number>} now tallene nu (fx en dato, der rettes)
 * @param {boolean} hasHistory er der gemt en månedsstatus før
 * @returns {string[]} nøglerne på de felter, der spørges om
 */
function guidedStatusKeys(fields, last, now, hasHistory){
    const has = (obj, key) => (obj[key] || 0) !== 0;
    const depot = ['stocks', 'depotCash'].some(k => has(last, k) || has(now, k));
    return fields.filter(f => !hasHistory || has(now, f.key) || (f.flow ? depot : has(last, f.key))).map(f => f.key);
}

/**
 * Hvornår et mål nås i det nuværende tempo - til linjen under målet på Oversigt.
 * @param {{target:number, current:number, deadline?:string|null, today:string, trend?:number|null}} g som goalProgress
 * @returns {{kind:'reached'|'eta'|'noProgress'|'noTrend', months?:number, onTrack?:boolean|null}}
 *   eta: months = hele måneder fra i dag; onTrack = før fristen (null uden frist).
 *   noProgress: værdien er ikke steget det seneste år. noTrend: for få månedsstatusser til et tempo.
 */
function goalPace(g){
    const p = goalProgress(g);
    if(p.reached) return {kind: 'reached'};
    if(g.trend === null || g.trend === undefined) return {kind: 'noTrend'};
    if(p.monthsAtTrend === null) return {kind: 'noProgress'};
    return {kind: 'eta', months: Math.ceil(p.monthsAtTrend), onTrack: g.deadline ? p.onTrack : null};
}

/**
 * Står der et beløb i teksten? Bruges af "Skjul beløb" til at finde det, der skal sløres.
 * Et beløb er et tal med tusindtalspunktum (12.500), et tal med "kr." efter (86 kr.)
 * eller med "mio."/"mia." efter. Datoer (28. sep. 2026), årstal og procenter tæller ikke.
 * @param {string} text
 * @returns {boolean}
 */
function containsAmount(text){
    return /(^|[^\d.,])\d{1,3}(\.\d{3})+(?![\d.])|\d(,\d+)?\s?(kr\.|mio\.|mia\.)/.test(text);
}

/**
 * Sidens versionsnummer i en index.html (<meta name="app-version">, sat af npm run stamp).
 * @param {string} html
 * @returns {string|null} null, hvis siden ikke har et
 */
function appVersionOf(html){
    return /<meta name="app-version" content="([0-9a-f]+)">/.exec(html)?.[1] || null;
}

/** Kortene på Oversigt i standardrækkefølgen (som på en computer). */
const OVERVIEW_SECTIONS = ['kpis', 'spend', 'chart', 'split', 'goals', 'next', 'tools'];

/**
 * Det gemte valg af kort på Oversigt ("Tilpas oversigt"), renset: ukendte kort fjernes, en
 * rækkefølge, der mangler et kort (fx et nyt), får det bagest, og mindst ét kort bliver vist.
 * @param {{hidden?:string[], order?:string[]}|null} saved
 * @param {string[]} [sections]
 * @returns {{hidden:string[], order:string[]|null}} order null: standardrækkefølgen
 */
function normalizeOverviewLayout(saved, sections = OVERVIEW_SECTIONS){
    const known = list => Array.isArray(list) ? [...new Set(list.filter(id => sections.includes(id)))] : null;
    const hidden = known(saved?.hidden) || [];
    const order = known(saved?.order);
    return {
        hidden: hidden.length < sections.length ? hidden : [],
        order: order ? order.concat(sections.filter(id => !order.includes(id))) : null
    };
}

/**
 * Flytter et punkt én plads op eller ned i en liste.
 * @param {string[]} list
 * @param {string} id
 * @param {-1|1} dir -1 op, 1 ned
 * @returns {string[]} en ny liste (den samme rækkefølge, hvis punktet står yderst)
 */
function moveInList(list, id, dir){
    const from = list.indexOf(id), to = from + dir;
    if(from < 0 || to < 0 || to >= list.length) return list.slice();
    const next = list.slice();
    [next[from], next[to]] = [next[to], next[from]];
    return next;
}

/**
 * "Nyt i Økonomis": de nyheder, der skal vises efter en opdatering. Nyhederne står med den
 * nyeste først og kendes på deres dato. En ny bruger (uden data) får ingen besked - alt er
 * nyt for dem - mens en, der har brugt siden før, men aldrig har set listen, får den nyeste.
 * @param {{date:string}[]} entries nyeste først
 * @param {string|null} lastSeen datoen på den nyeste nyhed, brugeren har set
 * @param {boolean} hasData har brugeren tal i appen
 * @returns {{date:string}[]} de nyheder, der er nye for brugeren (nyeste først)
 */
function unseenNews(entries, lastSeen, hasData){
    if(!entries.length) return [];
    if(!lastSeen) return hasData ? [entries[0]] : [];
    return entries.filter(e => e.date > lastSeen);
}

/**
 * Det år, kortet "Dit år i tal" på Oversigt ser tilbage på: det forrige år, i hele januar,
 * medmindre kortet er lukket for det år.
 * @param {string} today ISO-dato
 * @param {string|null} hiddenYear året, kortet sidst blev lukket for
 * @returns {number|null} null uden for januar, eller når kortet er lukket
 */
function yearReviewYear(today, hiddenYear){
    if(today.slice(5, 7) !== '01') return null;
    const year = Number(today.slice(0, 4)) - 1;
    return String(year) === String(hiddenYear) ? null : year;
}

// ==== Lær: værdimodellen og nøgletal, man kan regne på selv ====

/**
 * Gordons vækstmodel: hvad pengestrømme, der vokser med samme fart for altid, er værd i dag.
 * Værdi = næste års pengestrøm ÷ (krævet afkast − vækst), hvor næste år = i år × (1 + vækst).
 * (Berk og DeMarzo: Corporate Finance, kap. 9; Koller m.fl.: Valuation, om "continuing value".)
 * @param {number} cashFlow sidste års frie pengestrømme
 * @param {number} requiredReturn krævet afkast, fx 0.08
 * @param {number} growth vækst om året for altid, fx 0.03
 * @returns {number|null} null, hvis væksten ikke er lavere end det krævede afkast (så findes der ingen værdi)
 */
function gordonValue(cashFlow, requiredReturn, growth){
    if(!(requiredReturn > growth)) return null;
    return cashFlow * (1 + growth) / (requiredReturn - growth);
}

/**
 * "Regn baglæns": den vækst for altid, der får Gordons model til at give præcis prisen.
 * Løser pris = pengestrøm × (1 + g) ÷ (r − g) for g: g = (pris × r − pengestrøm) ÷ (pris + pengestrøm).
 * Pris og pengestrøm skal være i samme enhed (fx begge for hele selskabet eller begge pr. aktie).
 * @param {number} price
 * @param {number} cashFlow sidste års frie pengestrømme
 * @param {number} requiredReturn
 * @returns {number|null} null, hvis pris eller pengestrøm ikke er positiv
 */
function impliedGrowth(price, cashFlow, requiredReturn){
    if(!(price > 0) || !(cashFlow > 0)) return null;
    return (price * requiredReturn - cashFlow) / (price + cashFlow);
}

/**
 * Hele regnestykket i "Prøv selv" på Fundamental analyse: fra frie pengestrømme til værdi pr. aktie,
 * sammenlignet med kursen. Pengestrømme og antal aktier i samme enhed (fx mio.), kursen i kr. pr. aktie.
 * @param {{price:number|null, cashFlow:number|null, shares:number|null, requiredReturn:number, growth:number}} input
 * @returns {{error:string}|{nextCashFlow:number, firmValue:number, perShare:number, vsPrice:number, impliedGrowth:number}}
 *   error: 'missing' (et tal mangler), 'cashFlow' (pengestrømmen er 0 eller negativ), 'shares' / 'price' (skal være over 0),
 *   'growth' (væksten er ikke lavere end det krævede afkast). vsPrice er værdien pr. aktie ÷ kursen − 1.
 */
function valuationModel({price, cashFlow, shares, requiredReturn, growth}){
    if([price, cashFlow, shares].some(v => v === null || v === undefined || Number.isNaN(v))) return {error: 'missing'};
    if(!(cashFlow > 0)) return {error: 'cashFlow'};
    if(!(shares > 0)) return {error: 'shares'};
    if(!(price > 0)) return {error: 'price'};
    const firmValue = gordonValue(cashFlow, requiredReturn, growth);
    if(firmValue === null) return {error: 'growth'};
    const perShare = firmValue / shares;
    return {
        nextCashFlow: cashFlow * (1 + growth),
        firmValue,
        perShare,
        vsPrice: perShare / price - 1,
        impliedGrowth: impliedGrowth(price * shares, cashFlow, requiredReturn)
    };
}

/**
 * Prisnøgletal ud fra kurs, indtjening (EPS) og udbytte (DPS) pr. aktie. Et tal, der ikke giver
 * mening (fx P/E ved underskud), er null.
 * @param {number|null} price
 * @param {number|null} eps
 * @param {number|null} dps tomt felt = intet udbytte
 * @returns {{pe:number|null, earningsYield:number|null, dividendYield:number|null, payout:number|null}}
 */
function priceRatios(price, eps, dps){
    const hasPrice = price > 0;
    const hasEps = typeof eps === 'number' && !Number.isNaN(eps);
    const div = typeof dps === 'number' && !Number.isNaN(dps) ? dps : 0;
    return {
        pe: hasPrice && eps > 0 ? price / eps : null,
        earningsYield: hasPrice && hasEps ? eps / price : null,
        dividendYield: hasPrice && div >= 0 ? div / price : null,
        payout: eps > 0 && div >= 0 ? div / eps : null
    };
}

/**
 * Hvor langt man er i en "Test dig selv": antal besvarede og rigtige.
 * @param {(number|null)[]} answers det valgte svar pr. spørgsmål (null = ikke besvaret)
 * @param {number[]} correct det rigtige svar pr. spørgsmål
 * @returns {{answered:number, right:number, total:number, done:boolean}}
 */
function quizScore(answers, correct){
    const answered = correct.filter((_, i) => answers[i] !== null && answers[i] !== undefined).length;
    const right = correct.filter((c, i) => answers[i] === c).length;
    return {answered, right, total: correct.length, done: answered === correct.length};
}

/**
 * En fast månedlig opsparing med samme afkast hvert år. Indskuddet sættes ind sidst i hver
 * måned, og afkastet lægges til måned for måned med monthlyReturnFactor, så tolv måneder giver
 * præcis årets afkast.
 * @param {number} monthly indskud pr. måned i kr.
 * @param {number} years antal hele år
 * @param {number} yearlyReturn afkast om året, fx 0.068
 * @returns {number[]} værdien ved start (0) og efter hvert år: years + 1 tal
 */
function savingsPath(monthly, years, yearlyReturn){
    const factor = monthlyReturnFactor(1 + yearlyReturn);
    const path = [0];
    let balance = 0;
    for(let m = 1; m <= years * 12; m++){
        balance = balance * factor + monthly;
        if(m % 12 === 0) path.push(balance);
    }
    return path;
}

/**
 * "Regn selv" om ÅOP: den samme månedlige opsparing i to fonde med samme afkast før
 * omkostninger, men forskellig ÅOP. Afkastet efter omkostninger er afkast − ÅOP. Før skat, og
 * bankens kurtage og depotgebyr er ikke med.
 * Med 3.000 kr. om måneden i 30 år, 7 % og ÅOP 0,2 % mod 1,5 %: ca. 3,38 mio. mod 2,67 mio. kr.,
 * en forskel på ca. 709.000 kr. eller 21 % af den billigste fonds slutbeløb.
 * @param {{monthly:number|null, years:number, grossReturn:number, aopA:number|null, aopB:number|null}} input
 *   afkast og ÅOP som brøker, fx 0.07 og 0.002
 * @returns {{error:string}|{deposited:number, a:object, b:object, cheaper:'a'|'b'|null, difference:number, share:number}}
 *   Hver fond: {aop, netReturn, end, path}, hvor path er værdien efter hvert år (som savingsPath).
 *   cheaper er fonden med den laveste ÅOP (null ved samme ÅOP). difference er den billigste fonds
 *   slutbeløb minus den dyreste fonds (0 ved samme ÅOP), og share er difference ÷ den billigste
 *   fonds slutbeløb.
 *   error: 'missing' (et felt er tomt), 'monthly' (indskuddet skal være over 0), 'aop' (ÅOP skal
 *   være mellem 0 og 10 %), 'years' (et helt antal år, mindst 1).
 */
function compareFundCosts({monthly, years, grossReturn, aopA, aopB}){
    if([monthly, aopA, aopB].some(v => v === null || v === undefined || Number.isNaN(v))) return {error: 'missing'};
    if(!(monthly > 0)) return {error: 'monthly'};
    if(!(aopA >= 0 && aopA <= 0.1 && aopB >= 0 && aopB <= 0.1)) return {error: 'aop'};
    if(!(Number.isInteger(years) && years >= 1)) return {error: 'years'};
    const fund = aop => {
        const netReturn = grossReturn - aop;
        const path = savingsPath(monthly, years, netReturn);
        return {aop, netReturn, end: path[years], path};
    };
    const a = fund(aopA);
    const b = fund(aopB);
    const cheaper = aopA < aopB ? 'a' : aopB < aopA ? 'b' : null;
    const best = cheaper === 'b' ? b : a;
    const difference = Math.abs(a.end - b.end);
    return {deposited: monthly * 12 * years, a, b, cheaper, difference: cheaper ? difference : 0, share: cheaper ? difference / best.end : 0};
}

// Node-eksport, så tests kan importere funktionerne. Ignoreres i browseren.
if(typeof module !== 'undefined' && module.exports){
    module.exports = {
        savingsVsReturns, guidedStatusKeys, goalPace, yearReviewYear, unseenNews, normalizeOverviewLayout, moveInList, OVERVIEW_SECTIONS, containsAmount, appVersionOf, adjacentPeriod, yearColors, monthlyStatusSummary, cleanNote, suspiciousAmounts, NOTE_MAX_LENGTH, addMonthsIso, periodChoices, yearSummary, periodBounds, periodRows, periodReturn, periodOptions, monthSpan, yearInNumbers, portfolioTotals, recentChange, fireProgress, taxLimitStatus, projectTrend, projectionReaches,
        periodChanges, bestPeriods,
        planSync, applySync,
        CAPITAL_INCOME_LIMIT,
        monthlyStatusReminder, monthlyReminderIcs,
        calendarReminders, taxDates, TAX_DATES,
        pickNetWorthFigures,
        compareDebtStrategies,
        csvNumber, budgetExportRows,
        parseNumberToken, parseAmount, isExpression,
        TAX_RULES, taxYearFor, taxRulesFor,
        TAX_YEAR, ASK_DEPOSIT_LIMIT, TAX_LIMIT_27, ASK_TAX, AKT_TAX_LOW, AKT_TAX_HIGH,
        setDoubleDeduction, effectiveTaxLimit,
        monthlyReturnFactor, toRealValue,
        computeAskSeries, computeAktFinalValueForStartYear, findBestHarvestStartYear, computeAktSeries,
        computeMonthlyFinalValueForStartYear, findBestMonthlyHarvestStartYear, computeMonthlySeries,
        computeFireSeries,
        monthlyAmount, categoryTotal, budgetSummary,
        monthOf, shiftMonth, expensesInMonth, spentByCategory, budgetUse, monthSpending, spendWatch,
        FIXED_FILL_MONTHS, fixedExpenseId, fixedMonthlyAmount, setItemFixed, syncFixedExpenses, findFixedItem,
        fixedActiveIn, fixedNow, stopFixedFrom, changeFixedFrom, categoryAverage, categoryNameKey,
        budgetSnapshot, recordBudget, budgetInMonth, deletedCategories, changeBudgetFrom, spendingByMonth, monthsSummary,
        upsertByDate, mergeByDate, changedFields, normalizeDate,
        CEPOS_WEALTH_TABLE, CEPOS_PENSION_TAX, CEPOS_SOURCE, findWealthRow, comparableNetWorth, estimatePercentile,
        parseDanishAmount, findHeaderRowIndex, parseCSV,
        TINGLYSNING, MIN_UDBETALING, MAX_REALKREDIT, HIGH_DEBT_FACTOR, HIGH_LTV, RENTEFRADRAG,
        annuityPayment, purchaseCosts, loanSplit, interestDeductionValue, loanCapacity,
        simulateBuyVsRent, simulateDebtPayoff,
        PAL_SKAT, PENSION_LIMITS, BOERNEOPSPARING, folkepensionAge, simulatePension,
        backupReminderDue, fileCoversLocalData, emergencyFundMonths, xirr, portfolioCashFlows,
        BACKUP_REMIND_SAFARI_DAYS, isIOSDevice, isIOSSafariTab, backupRemindDays, shouldRequestPersist,
        monthlyTrend, goalProgress,
        gordonValue, impliedGrowth, valuationModel, priceRatios, quizScore, savingsPath, compareFundCosts
    };
}
