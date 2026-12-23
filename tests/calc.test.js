// Kør med: npm test  (eller: node --test tests/)
// Tester den rene beregningslogik i js/calc.js - ingen browser nødvendig.
const { test, describe, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const calc = require('../js/calc.js');

const {
    TAX_LIMIT_27, ASK_TAX, AKT_TAX_LOW, AKT_TAX_HIGH,
    setDoubleDeduction, effectiveTaxLimit,
    monthlyReturnFactor, toRealValue,
    computeAskSeries, computeAktFinalValueForStartYear, findBestHarvestStartYear, computeAktSeries,
    computeMonthlyFinalValueForStartYear, findBestMonthlyHarvestStartYear, computeMonthlySeries,
    computeFireSeries,
    monthlyAmount, categoryTotal, budgetSummary,
    upsertByDate, mergeByDate, changedFields, normalizeDate,
    CEPOS_WEALTH_TABLE, CEPOS_PENSION_TAX, findWealthRow, comparableNetWorth, estimatePercentile,
    parseDanishAmount, findHeaderRowIndex, parseCSV,
    annuityPayment, purchaseCosts, loanSplit, interestDeductionValue, loanCapacity,
    simulateBuyVsRent, simulateDebtPayoff,
    PAL_SKAT, PENSION_LIMITS, folkepensionAge, simulatePension,
    backupReminderDue, fileCoversLocalData, emergencyFundMonths, xirr, portfolioCashFlows,
    isIOSDevice, isIOSSafariTab, backupRemindDays, shouldRequestPersist,
    monthlyTrend, goalProgress
} = calc;

/**
 * Indlæser calc.js på ny med uret stillet til `now`, som når siden åbnes den dag. Årets
 * satser sættes, når filen indlæses, så tests med kendte tal for et bestemt år bruger dette.
 */
function loadCalcAt(now){
    const path = require.resolve('../js/calc.js');
    mock.timers.enable({apis: ['Date'], now});
    try{
        delete require.cache[path];
        return require(path);
    } finally {
        mock.timers.reset();
        delete require.cache[path];
    }
}
const calc2026 = loadCalcAt(new Date(2026, 5, 1));
const calc2027 = loadCalcAt(new Date(2027, 5, 1));

const approx = (actual, expected, tolerance = 1e-6) =>
    assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected} (±${tolerance})`);

afterEach(() => setDoubleDeduction(false));

describe('skattesatser', () => {
    test('konstanterne er årets satser fra tabellen', () => {
        const rules = calc.taxRulesFor(new Date());
        assert.equal(calc.TAX_YEAR, calc.taxYearFor(new Date()));
        assert.equal(TAX_LIMIT_27, rules.taxLimit27);
        assert.equal(calc.ASK_DEPOSIT_LIMIT, rules.askDepositLimit);
        assert.equal(ASK_TAX, 0.17);
        assert.equal(AKT_TAX_LOW, 0.27);
        assert.equal(AKT_TAX_HIGH, 0.42);
        assert.equal(PAL_SKAT, 0.153);
        assert.deepEqual(PENSION_LIMITS, rules.pensionLimits);
    });

    test('dobbelt fradrag fordobler 27%-grænsen', () => {
        assert.equal(effectiveTaxLimit(), TAX_LIMIT_27);
        setDoubleDeduction(true);
        assert.equal(effectiveTaxLimit(), TAX_LIMIT_27 * 2);
        setDoubleDeduction(false);
        assert.equal(effectiveTaxLimit(), TAX_LIMIT_27);
    });
});

describe('satser pr. år', () => {
    // Kilder: skat.dk og Skatteministeriets satser og beløbsgrænser (se TAX_RULES i calc.js).
    test('2026', () => {
        const r = calc.TAX_RULES[2026];
        assert.deepEqual([r.askDepositLimit, r.taxLimit27, r.capitalIncomeLimit, r.rentefradrag.thresholdPerAdult],
            [174200, 79400, 55000, 50000]);
        assert.deepEqual(r.pensionLimits, { aldersopsparing: 9900, aldersopsparingNearPension: 64200, ratepension: 68700 });
    });

    test('2027 (gældende lov; ASK-loftet på 500.000 kr. og skatteaftalen er ikke vedtaget)', () => {
        const r = calc.TAX_RULES[2027];
        assert.deepEqual([r.askDepositLimit, r.taxLimit27, r.capitalIncomeLimit, r.rentefradrag.thresholdPerAdult],
            [179300, 89600, 56600, 50000]);
        assert.deepEqual(r.pensionLimits, { aldersopsparing: 10200, aldersopsparingNearPension: 66000, ratepension: 70700 });
    });

    test('satserne er de samme begge år; kun grænserne følger året', () => {
        for(const year of [2026, 2027]){
            const r = calc.TAX_RULES[year];
            assert.deepEqual([r.askTax, r.aktTaxLow, r.aktTaxHigh, r.palSkat], [0.17, 0.27, 0.42, 0.153], String(year));
            assert.deepEqual(r.boerneopsparing, { perYear: 6000, total: 72000 });
        }
    });

    test('hvert år har de samme felter', () => {
        const fields = r => Object.keys(r).sort().map(k => typeof r[k] === 'object' ? `${k}:${Object.keys(r[k]).sort()}` : k);
        for(const r of Object.values(calc.TAX_RULES)) assert.deepEqual(fields(r), fields(calc.TAX_RULES[2026]));
    });

    test('året skifter ved midnat nytårsnat (lokal tid)', () => {
        assert.equal(calc.taxYearFor(new Date(2026, 11, 31, 23, 59, 59, 999)), 2026);
        assert.equal(calc.taxYearFor(new Date(2027, 0, 1, 0, 0, 0)), 2027);
        assert.equal(calc.taxRulesFor(new Date(2026, 11, 31, 23, 59)).askDepositLimit, 174200);
        assert.equal(calc.taxRulesFor(new Date(2027, 0, 1, 0, 1)).askDepositLimit, 179300);
    });

    test('før tabellen: det første år; efter tabellen: det nyeste år', () => {
        assert.equal(calc.taxYearFor(new Date(2025, 5, 1)), 2026);
        const last = Math.max(...Object.keys(calc.TAX_RULES).map(Number));
        assert.equal(calc.taxYearFor(new Date(last + 3, 5, 1)), last);
    });
});

describe('satserne, når calc.js indlæses på en bestemt dato', () => {
    test('nytårsaften kl. 23.59 gælder 2026', () => {
        const c = loadCalcAt(new Date(2026, 11, 31, 23, 59, 59));
        assert.equal(c.TAX_YEAR, 2026);
        assert.deepEqual([c.ASK_DEPOSIT_LIMIT, c.TAX_LIMIT_27, c.CAPITAL_INCOME_LIMIT], [174200, 79400, 55000]);
        assert.equal(c.PENSION_LIMITS.ratepension, 68700);
        assert.equal(c.RENTEFRADRAG.thresholdPerAdult, 50000);
    });

    test('nytårsdag kl. 00.00 gælder 2027 – uden en ny udgivelse', () => {
        const c = loadCalcAt(new Date(2027, 0, 1, 0, 0, 0));
        assert.equal(c.TAX_YEAR, 2027);
        assert.deepEqual([c.ASK_DEPOSIT_LIMIT, c.TAX_LIMIT_27, c.CAPITAL_INCOME_LIMIT], [179300, 89600, 56600]);
        assert.deepEqual(c.PENSION_LIMITS, { aldersopsparing: 10200, aldersopsparingNearPension: 66000, ratepension: 70700 });
        assert.equal(c.RENTEFRADRAG.thresholdPerAdult, 50000);
        // Beregningerne bruger også det nye års grænse.
        assert.equal(c.taxLimitStatus({realizedGains: 85000}).above, 0);
        c.setDoubleDeduction(true);
        assert.equal(c.effectiveTaxLimit(), 179200);
    });
});

describe('afkast og inflation', () => {
    test('månedsfaktoren ganget 12 gange giver årsafkastet', () => {
        approx(Math.pow(monthlyReturnFactor(1.08), 12), 1.08);
        assert.equal(monthlyReturnFactor(1.0), 1);
    });

    test('toRealValue deflaterer med inflationen pr. år', () => {
        approx(toRealValue(102, 1, 1.02), 100);
        approx(toRealValue(100 * 1.02 ** 5, 5, 1.02), 100);
        assert.equal(toRealValue(500, 0, 1.03), 500);
    });
});

describe('aktiesparekonto (ASK)', () => {
    test('beskatter årets gevinst med 17% (lagerbeskatning)', () => {
        const s = computeAskSeries(1, 1.08, 100000, false);
        assert.equal(s.length, 2);
        assert.deepEqual(s[0], { year: 0, value: 100000, taxPaid: 0 });
        approx(s[1].value, 106640);   // 108.000 - 17% af 8.000
        approx(s[1].taxPaid, 1360);
    });

    test('betales skatten udefra, vokser kontoen ubeskattet', () => {
        const s = computeAskSeries(1, 1.08, 100000, true);
        approx(s[1].value, 108000);
        approx(s[1].taxPaid, 1360);   // skatten opgøres stadig, den trækkes bare ikke
    });

    test('uden afkast sker der ingenting', () => {
        const s = computeAskSeries(5, 1.0, 50000, false);
        assert.ok(s.every(p => p.value === 50000 && p.taxPaid === 0));
    });

    test('25 år, 100.000 kr., 8%: kendt slutværdi', () => {
        approx(Math.round(computeAskSeries(25, 1.08, 100000, false).at(-1).value), 498888);
    });
});

describe('aktiedepot (engangsindskud)', () => {
    test('ét år: hele gevinsten realiseres til 27%', () => {
        const { series, harvestStartYear } = computeAktSeries(1, 1.08, 100000, false);
        assert.equal(harvestStartYear, 1);
        assert.deepEqual(series[1], { year: 1, value: 105840, taxAt27: 2160, taxAt42: 0 });
    });

    test('gevinst over grænsen beskattes progressivt med 42%', () => {
        const expectedTax = TAX_LIMIT_27 * AKT_TAX_LOW + (1000000 - TAX_LIMIT_27) * AKT_TAX_HIGH;
        approx(computeAktFinalValueForStartYear(1, 2.0, 1000000, false, 1), 2000000 - expectedTax);
        // Kendte tal: grænsen 79.400 kr. i 2026 og 89.600 kr. i 2027.
        assert.equal(calc2026.computeAktFinalValueForStartYear(1, 2.0, 1000000, false, 1), 1591910);
        assert.equal(calc2027.computeAktFinalValueForStartYear(1, 2.0, 1000000, false, 1), 1593440);
    });

    test('dobbelt fradrag giver lavere skat på samme gevinst', () => {
        for(const [c, expected] of [[calc2026, 1603820], [calc2027, 1606880]]){
            const single = c.computeAktFinalValueForStartYear(1, 2.0, 1000000, false, 1);
            c.setDoubleDeduction(true);
            const double = c.computeAktFinalValueForStartYear(1, 2.0, 1000000, false, 1);
            c.setDoubleDeduction(false);
            assert.equal(double, expected);
            assert.ok(double > single);
        }
    });

    test('den optimale realiseringsstrategi er aldrig dårligere end at vente', () => {
        for (const [years, ret, cash] of [[25, 1.08, 100000], [10, 1.05, 500000], [40, 1.10, 20000]]) {
            const best = findBestHarvestStartYear(years, ret, cash, false);
            assert.ok(best >= 1 && best <= years);
            const withHarvest = computeAktFinalValueForStartYear(years, ret, cash, false, best);
            const noHarvest = computeAktFinalValueForStartYear(years, ret, cash, false, years);
            assert.ok(withHarvest >= noHarvest, `${years}y/${ret}/${cash}: ${withHarvest} < ${noHarvest}`);
        }
    });

    test('25 år, 100.000 kr., 8%: kendt strategi og slutværdi (grænsen i 2026)', () => {
        const c = calc2026;
        const best = c.findBestHarvestStartYear(25, 1.08, 100000, false);
        assert.equal(best, 19);
        const withHarvest = c.computeAktFinalValueForStartYear(25, 1.08, 100000, false, best);
        const noHarvest = c.computeAktFinalValueForStartYear(25, 1.08, 100000, false, 25);
        assert.equal(Math.round(withHarvest), 496847);
        assert.equal(Math.round(withHarvest - noHarvest), 45726);
    });

    test('der realiseres aldrig mere end 27%-grænsen i et høstår', () => {
        const { series } = computeAktSeries(25, 1.08, 100000, false);
        const maxTaxAt27 = TAX_LIMIT_27 * AKT_TAX_LOW;
        for (const p of series.slice(1, -1)) {
            assert.ok(p.taxAt27 <= maxTaxAt27 + 1e-9, `år ${p.year}: ${p.taxAt27} > ${maxTaxAt27}`);
            assert.equal(p.taxAt42, 0);
        }
    });

    test('serien og slutværdi-funktionen er enige om slutresultatet', () => {
        const { series, harvestStartYear } = computeAktSeries(15, 1.07, 250000, true);
        approx(series.at(-1).value, computeAktFinalValueForStartYear(15, 1.07, 250000, true, harvestStartYear), 1e-6);
    });
});

describe('aktiedepot (månedlig indbetaling)', () => {
    test('uden afkast er værdien lig det indbetalte, og der betales ingen skat', () => {
        const { series } = computeMonthlySeries(2, 1.0, 1000, 500);
        assert.equal(series[1].invested, 1000 + 12 * 500);
        assert.equal(series[2].invested, 1000 + 24 * 500);
        approx(series[2].value, 13000);
        assert.ok(series.every(p => p.taxAt27 === 0 && p.taxAt42 === 0));
    });

    test('indbetalt kapital vokser lineært med årene', () => {
        const { series } = computeMonthlySeries(10, 1.08, 20000, 3000);
        series.forEach(p => assert.equal(p.invested, 20000 + 12 * 3000 * p.year));
    });

    test('den optimale strategi er aldrig dårligere end at vente', () => {
        const best = findBestMonthlyHarvestStartYear(25, 1.08, 0, 3000);
        assert.equal(best, 17);
        const withHarvest = computeMonthlyFinalValueForStartYear(25, 1.08, 0, 3000, best);
        const noHarvest = computeMonthlyFinalValueForStartYear(25, 1.08, 0, 3000, 25);
        assert.ok(withHarvest >= noHarvest);
    });

    test('serien og slutværdi-funktionen er enige', () => {
        const { series, harvestStartYear } = computeMonthlySeries(12, 1.06, 5000, 2500);
        approx(series.at(-1).value, computeMonthlyFinalValueForStartYear(12, 1.06, 5000, 2500, harvestStartYear), 1e-6);
    });
});

describe('FIRE', () => {
    test('uden afkast lægges der bare indbetalinger til', () => {
        const s = computeFireSeries(1000, 100, 1.0, 3);
        assert.deepEqual(s.map(p => p.value), [1000, 2200, 3400, 4600]);
    });

    test('uden indbetalinger vokser startkapitalen med årsafkastet', () => {
        approx(computeFireSeries(1000, 0, 1.08, 1)[1].value, 1080);
        approx(computeFireSeries(1000, 0, 1.08, 10)[10].value, 1000 * 1.08 ** 10, 1e-6);
    });

    test('serien har ét punkt pr. år inkl. år 0', () => {
        assert.equal(computeFireSeries(0, 100, 1.05, 60).length, 61);
    });
});

describe('budget', () => {
    test('kategoritotal summerer beløb og ignorerer ugyldige', () => {
        const items = { bolig: [{ label: 'Husleje', amount: '7500' }, { label: 'El', amount: 700 }, { label: '?', amount: 'x' }] };
        assert.equal(categoryTotal(items, 'bolig'), 8200);
        assert.equal(categoryTotal(items, 'mad'), 0);
        assert.equal(categoryTotal({}, 'bolig'), 0);
    });

    test('ikke-månedlige poster omregnes til pr. måned', () => {
        assert.equal(monthlyAmount({ amount: 1200, freq: 12 }), 100);
        assert.equal(monthlyAmount({ amount: 900, freq: 3 }), 300);
        assert.equal(monthlyAmount({ amount: 500 }), 500);          // gamle poster uden freq er månedlige
        assert.equal(monthlyAmount({ amount: 'x', freq: 12 }), 0);
        const items = { forsikring: [{ amount: 6000, freq: 12 }, { amount: 250, freq: 1 }] };
        assert.equal(categoryTotal(items, 'forsikring'), 750);
    });

    test('opsummering fordeler på 50/30/20-grupper', () => {
        const cats = [{ id: 'a', group: 'behov' }, { id: 'b', group: 'onsker' }, { id: 'c', group: 'opsparing' }, { id: 'd', group: 'behov' }];
        const items = { a: [{ amount: 5000 }], b: [{ amount: 3000 }], c: [{ amount: 24000, freq: 12 }], d: [{ amount: 1000 }] };
        const s = budgetSummary(cats, items);
        assert.deepEqual(s.values, [5000, 3000, 2000, 1000]);
        assert.equal(s.sum, 11000);
        assert.deepEqual(s.groupSums, { behov: 6000, onsker: 3000, opsparing: 2000 });
    });

    test('tomt budget giver nuller', () => {
        const s = budgetSummary([{ id: 'a', group: 'behov' }], {});
        assert.equal(s.sum, 0);
        assert.deepEqual(s.groupSums, { behov: 0, onsker: 0, opsparing: 0 });
    });
});

describe('historik pr. dato', () => {
    const h = [{ date: '2026-07-31', v: 1 }, { date: '2026-08-31', v: 2 }];

    test('ny dato indsættes sorteret, intet erstattes', () => {
        const r = upsertByDate(h, { date: '2026-08-15', v: 9 });
        assert.deepEqual(r.history.map(x => x.date), ['2026-07-31', '2026-08-15', '2026-08-31']);
        assert.equal(r.replaced, null);
    });

    test('eksisterende dato erstattes, og det gamle punkt returneres', () => {
        const r = upsertByDate(h, { date: '2026-08-31', v: 5 });
        assert.equal(r.history.length, 2);
        assert.equal(r.history[1].v, 5);
        assert.deepEqual(r.replaced, { date: '2026-08-31', v: 2 });
    });

    test('den oprindelige liste ændres ikke', () => {
        upsertByDate(h, { date: '2026-08-31', v: 5 });
        assert.equal(h[1].v, 2);
    });

    test('fletning melder hvilke datoer der erstattes', () => {
        const r = mergeByDate(h, [{ date: '2026-08-31', v: 7 }, { date: '2026-09-30', v: 8 }, { date: '2026-07-31', v: 6 }]);
        assert.deepEqual(r.replacedDates, ['2026-07-31', '2026-08-31']);
        assert.equal(r.addedCount, 1);
        assert.deepEqual(r.history.map(x => x.v), [6, 7, 8]);
    });
});

describe('ændringer og datoer', () => {
    test('kun felter der faktisk ændres, kommer med', () => {
        const fields = [['cash', 'Kontanter'], ['stocks', 'Aktier'], ['debt', 'Gæld']];
        assert.deepEqual(changedFields({ cash: 100, stocks: 50 }, { cash: 100, stocks: 80, debt: 10 }, fields), [
            { key: 'stocks', label: 'Aktier', from: 50, to: 80 },
            { key: 'debt', label: 'Gæld', from: 0, to: 10 }
        ]);
        assert.deepEqual(changedFields({ cash: 1 }, { cash: 1 }, fields), []);
    });

    test('forstår ISO og danske datoformater', () => {
        assert.equal(normalizeDate('2026-08-31'), '2026-08-31');
        assert.equal(normalizeDate('31-08-2026'), '2026-08-31');
        assert.equal(normalizeDate('31.08.2026'), '2026-08-31');
        assert.equal(normalizeDate('1/9/2026'), '2026-09-01');
        assert.equal(normalizeDate(' 2026-9-1 '), '2026-09-01');
    });

    test('afviser ugyldige datoer', () => {
        assert.equal(normalizeDate('31-02-2026'), null);
        assert.equal(normalizeDate('2026-13-01'), null);
        assert.equal(normalizeDate('i går'), null);
        assert.equal(normalizeDate(''), null);
        assert.equal(normalizeDate(undefined), null);
    });
});

describe('formue: placering', () => {
    test('én række pr. alder fra 18 til 90, og alderen klemmes', () => {
        assert.equal(CEPOS_WEALTH_TABLE.length, 73);
        CEPOS_WEALTH_TABLE.forEach((row, i) => assert.equal(row.age, 18 + i));
        assert.equal(findWealthRow(33).age, 33);
        assert.equal(findWealthRow(27).age, 27);
        assert.equal(findWealthRow(17).age, 18);
        assert.equal(findWealthRow(120).age, 90);
    });

    test('CEPOS 2026: kendte tal for 40-årige', () => {
        assert.deepEqual(findWealthRow(40), { age: 40, avg: 1547000, p10: -55000, p25: 178000, p50: 750000, p75: 1627000, p90: 2899000, p95: 4124000, p99: 10096000 });
    });

    test('percentilgrænserne stiger inden for hver alder', () => {
        for(const r of CEPOS_WEALTH_TABLE){
            const seq = [r.p10, r.p25, r.p50, r.p75, r.p90, r.p95, r.p99];
            for(let i = 1; i < seq.length; i++) assert.ok(seq[i] >= seq[i - 1], `alder ${r.age}`);
        }
    });

    test('pensionen tæller med efter 40 % skat, som i CEPOS\' tal', () => {
        assert.equal(CEPOS_PENSION_TAX, 0.40);
        assert.equal(comparableNetWorth(1000000, 500000), 800000);
        assert.equal(comparableNetWorth(1000000, 0), 1000000);
    });

    test('percentilen rammer de kendte grænser præcist', () => {
        const row = findWealthRow(30);
        assert.equal(estimatePercentile(row.p10, row), 10);
        assert.equal(estimatePercentile(row.p50, row), 50);
        assert.equal(estimatePercentile(row.p90, row), 90);
        assert.equal(estimatePercentile(row.p99, row), 99);
    });

    test('percentilen er begrænset til 0-100 og stiger med formuen', () => {
        const row = findWealthRow(40);
        assert.equal(estimatePercentile(-1e9, row), 0);
        assert.equal(estimatePercentile(1e12, row), 100);
        let last = -1;
        for (let v = -300000; v <= 30000000; v += 100000) {
            const p = estimatePercentile(v, row);
            assert.ok(p >= last, `faldt ved ${v}`);
            last = p;
        }
    });
});

describe('parsing af danske tal', () => {
    test('forstår tusindtalspunktum og decimalkomma', () => {
        assert.equal(parseDanishAmount('10.099,00 kr.'), 10099);
        assert.equal(parseDanishAmount('1.234'), 1234);
        assert.equal(parseDanishAmount('12,7'), 13);
        assert.equal(parseDanishAmount('-500 kr.'), -500);
    });

    test('tomt eller ugyldigt giver 0', () => {
        assert.equal(parseDanishAmount(''), 0);
        assert.equal(parseDanishAmount(null), 0);
        assert.equal(parseDanishAmount('abc'), 0);
    });
});

describe('CSV', () => {
    test('finder overskriftsrækken selv hvis der er en titel-linje først', () => {
        assert.equal(findHeaderRowIndex([['Min tabel'], ['Dato', 'Værdi']]), 1);
        assert.equal(findHeaderRowIndex([['Dato', 'Værdi']]), 0);
        assert.equal(findHeaderRowIndex([['a'], ['b']]), -1);
    });

    test('opdager selv om filen bruger semikolon eller komma', () => {
        assert.deepEqual(parseCSV('a;b\n1;2'), [['a', 'b'], ['1', '2']]);
        assert.deepEqual(parseCSV('a,b\r\n1,2\r\n'), [['a', 'b'], ['1', '2']]);
    });

    test('respekterer anførselstegn, også med separator og "" indeni', () => {
        assert.deepEqual(parseCSV('"x;y";2'), [['x;y', '2']]);
        assert.deepEqual(parseCSV('"say ""hi""";3'), [['say "hi"', '3']]);
    });

    test('springer tomme linjer over', () => {
        assert.deepEqual(parseCSV('a;b\n\n1;2\n   \n'), [['a', 'b'], ['1', '2']]);
        assert.deepEqual(parseCSV(''), []);
    });
});

describe('bolig og lån: grundelementer', () => {
    test('annuitetsydelse matcher den kendte formel', () => {
        approx(annuityPayment(1000000, 0.04, 30), 4774.153, 0.001);
        approx(annuityPayment(120000, 0, 10), 1000);
        assert.equal(annuityPayment(0, 0.05, 30), 0);
    });

    test('tinglysning 2026: skøde 1.850 + 0,6 %, pant 1.825 + 1,25 % pr. lån', () => {
        assert.deepEqual(purchaseCosts(3000000, 2400000, 450000, 0), { skoede: 19850, pant: 39275, other: 0, total: 59125 });
        assert.equal(purchaseCosts(2000000, 0, 0, 15000).total, 1850 + 12000 + 15000);
    });

    test('realkredit højst 80 % af prisen, resten i banken', () => {
        assert.deepEqual(loanSplit(3000000, 150000), { loan: 2850000, realkredit: 2400000, bank: 450000 });
        assert.deepEqual(loanSplit(3000000, 1000000), { loan: 2000000, realkredit: 2000000, bank: 0 });
        assert.deepEqual(loanSplit(1000000, 2000000), { loan: 0, realkredit: 0, bank: 0 });
    });

    test('rentefradrag: 33 % op til 50.000 kr. pr. voksen, 25 % derover', () => {
        assert.equal(interestDeductionValue(40000, 1), 13200);
        approx(interestDeductionValue(80000, 1), 50000 * 0.33 + 30000 * 0.25);
        assert.equal(interestDeductionValue(80000, 2), 26400);
        assert.equal(interestDeductionValue(-5, 1), 0);
    });
});

describe('hvor meget kan jeg låne', () => {
    const base = { income: 900000, savings: 400000, existingDebt: 50000, debtFactorLimit: 4, maxMonthlyPayment: 0,
        realkreditRate: 0.04, bidragssats: 0.0075, realkreditYears: 30, bankRate: 0.065, bankYears: 20, otherCosts: 25000 };

    test('gældsfaktoren begrænser: 4 × 900.000 - 50.000 i lån', () => {
        const r = loanCapacity(base);
        assert.equal(r.binding, 'debtFactor');
        assert.equal(r.maxPrice, 3852000);
        approx(r.details.debtFactor, 4, 0.001);
        approx(r.details.loan, 3550000, 1000);
    });

    test('lille opsparing: udbetalingen på 5 % begrænser', () => {
        const r = loanCapacity({ ...base, savings: 100000, income: 2000000 });
        assert.equal(r.binding, 'downPayment');
        assert.ok(r.details.downPayment >= 0.05 * r.maxPrice);
        assert.ok(loanCapacity({ ...base, savings: 100000, income: 2000000 }).maxPrice < 100000 / 0.05);
    });

    test('ydelsesgrænsen overholdes, når den er sat', () => {
        const r = loanCapacity({ ...base, maxMonthlyPayment: 12000 });
        assert.equal(r.binding, 'payment');
        assert.ok(r.details.monthly <= 12000);
        const above = loanCapacity({ ...base, maxMonthlyPayment: 12000 });
        assert.ok(above.limits.payment < above.limits.debtFactor);
    });

    test('ved maksprisen er alle krav opfyldt', () => {
        for(const variant of [base, { ...base, savings: 150000 }, { ...base, maxMonthlyPayment: 15000 }, { ...base, existingDebt: 0, income: 500000 }]){
            const r = loanCapacity(variant);
            const d = r.details;
            assert.ok(d.downPayment >= 0.05 * r.maxPrice - 1, 'udbetaling');
            assert.ok(d.debtFactor <= variant.debtFactorLimit + 1e-9, 'gældsfaktor');
            if(variant.maxMonthlyPayment) assert.ok(d.monthly <= variant.maxMonthlyPayment + 1e-6, 'ydelse');
        }
    });

    test('opsparing, der ikke dækker omkostningerne, giver 0', () => {
        assert.equal(loanCapacity({ ...base, savings: 20000 }).maxPrice, 0);
    });
});

describe('køb eller leje', () => {
    const zero = { realkreditRate: 0, bidragssats: 0, realkreditYears: 30, bankRate: 0, bankYears: 20,
        propertyTaxYearly: 0, maintenancePct: 0, ownerCostsMonthly: 0, priceGrowth: 0, otherBuyCosts: 0,
        sellCostsPct: 0, rentGrowth: 0, depositMonths: 3, investReturn: 0, adults: 1 };

    test('kontantkøb uden udgifter: køber sparer præcis huslejen', () => {
        const r = simulateBuyVsRent({ ...zero, price: 1000000, downPayment: 1000000, rentMonthly: 5000, years: 1 });
        const skoede = 1850 + 6000;
        assert.equal(r.upfront, 1000000 + skoede);
        assert.equal(r.final.buyer, 1000000 + 12 * 5000);           // boligen + investeret husleje-besparelse
        assert.equal(r.final.renter, 1000000 + skoede);              // hele startformuen, depositum retur
        assert.equal(r.breakEvenYear, 1);
    });

    test('begge starter med samme formue minus køberens omkostninger', () => {
        const r = simulateBuyVsRent({ ...zero, price: 2000000, downPayment: 100000, rentMonthly: 8000, years: 5 });
        approx(r.series[0].renter - r.series[0].buyer, r.costs.total, 1e-6);
    });

    test('lån afdrages og restgælden falder', () => {
        const r = simulateBuyVsRent({ ...zero, realkreditRate: 0.04, bankRate: 0.06, price: 3000000, downPayment: 150000, rentMonthly: 12000, years: 10 });
        for(let i = 1; i < r.series.length; i++) assert.ok(r.series[i].debt < r.series[i - 1].debt);
    });

    test('højere boligprisstigning favoriserer køb', () => {
        const p = { ...zero, realkreditRate: 0.04, price: 3000000, downPayment: 300000, rentMonthly: 13000, investReturn: 0.05, years: 15 };
        const low = simulateBuyVsRent({ ...p, priceGrowth: 0 });
        const high = simulateBuyVsRent({ ...p, priceGrowth: 0.04 });
        assert.ok(high.final.buyer - high.final.renter > low.final.buyer - low.final.renter);
    });
});

describe('gældsafvikling', () => {
    test('rentefrit lån betales af på præcis antal måneder', () => {
        const r = simulateDebtPayoff([{ name: 'A', balance: 12000, rate: 0, minPayment: 1000 }], 0, 'avalanche');
        assert.equal(r.feasible, true);
        assert.equal(r.months, 12);
        assert.equal(r.totalInterest, 0);
        assert.equal(r.balances.length, 13);
        assert.equal(r.balances.at(-1), 0);
    });

    test('lavine giver aldrig mere rente end snebold', () => {
        const debts = [
            { name: 'Kreditkort', balance: 10000, rate: 0.20, minPayment: 200 },
            { name: 'Billån', balance: 2000, rate: 0.05, minPayment: 100 },
            { name: 'Forbrugslån', balance: 30000, rate: 0.12, minPayment: 600 }
        ];
        const av = simulateDebtPayoff(debts, 500, 'avalanche');
        const sb = simulateDebtPayoff(debts, 500, 'snowball');
        const min = simulateDebtPayoff(debts, 500, 'minimum');
        assert.ok(av.totalInterest <= sb.totalInterest);
        assert.ok(sb.totalInterest < min.totalInterest);
        assert.ok(av.months <= min.months);
        assert.equal(sb.payoff[0].name, 'Billån');            // mindste restgæld først
        assert.equal(av.payoff[0].name, 'Kreditkort');         // højeste rente først
    });

    test('ydelse under renten bliver aldrig betalt', () => {
        const r = simulateDebtPayoff([{ name: 'A', balance: 100000, rate: 0.24, minPayment: 1000 }], 0, 'avalanche');
        assert.equal(r.feasible, false);
        assert.equal(r.months, null);
    });

    test('restgælden falder hver måned, når ydelsen dækker renten', () => {
        const r = simulateDebtPayoff([{ name: 'A', balance: 50000, rate: 0.08, minPayment: 1500 }], 200, 'snowball');
        for(let i = 1; i < r.balances.length; i++) assert.ok(r.balances[i] < r.balances[i - 1]);
    });
});

describe('pension', () => {

    test('folkepensionsalder: 67-70 er vedtaget, derover skøn', () => {
        assert.deepEqual(folkepensionAge(1960), { age: 67, legislated: true });
        assert.deepEqual(folkepensionAge(1963), { age: 68, legislated: true });
        assert.deepEqual(folkepensionAge(1970), { age: 69, legislated: true });
        assert.deepEqual(folkepensionAge(1971), { age: 70, legislated: true });
        assert.deepEqual(folkepensionAge(1976), { age: 71, legislated: false });
        assert.deepEqual(folkepensionAge(1987, 6), { age: 72.5, legislated: false });
        assert.deepEqual(folkepensionAge(1987, 7), { age: 73, legislated: false });
        assert.deepEqual(folkepensionAge(2000), { age: 74, legislated: false });
    });

    test('uden afkast er formuen opsparing + indbetalinger, fordelt jævnt ud', () => {
        const r = simulatePension({ currentAge: 60, retirementAge: 65, currentSavings: 100000, monthlyContribution: 1000,
            annualReturn: 0, annualCosts: 0, inflation: 0, payoutYears: 10, payoutTaxRate: 0 });
        assert.equal(r.balanceAtRetirement, 160000);
        assert.equal(r.totalContributions, 60000);
        approx(r.monthlyPayoutGross, 160000 / 120);
    });

    test('afkast efter omkostninger og PAL-skat', () => {
        const r = simulatePension({ currentAge: 50, retirementAge: 51, currentSavings: 100000, monthlyContribution: 0,
            annualReturn: 0.10, annualCosts: 0, inflation: 0, payoutYears: 10, payoutTaxRate: 0 });
        approx(r.netAnnualReturn, 0.0847);
        approx(r.balanceAtRetirement, 108470, 1e-6);
    });

    test('udbetalingen tømmer præcis formuen, og skat trækkes fra netto', () => {
        const r = simulatePension({ currentAge: 30, retirementAge: 69, currentSavings: 100000, monthlyContribution: 4000,
            annualReturn: 0.06, annualCosts: 0.006, inflation: 0.02, payoutYears: 20, payoutTaxRate: 0.37 });
        approx(r.series.at(-1).balance, 0, 1e-3);
        approx(r.monthlyPayoutNet, r.monthlyPayoutGross * 0.63);
        assert.ok(r.balanceAtRetirementReal < r.balanceAtRetirement);
    });
});

describe('backup-påmindelse', () => {
    const day = 24 * 60 * 60 * 1000, now = Date.parse('2026-09-24T12:00:00Z');
    test('ingen data, ingen påmindelse', () => {
        assert.equal(backupReminderDue({hasData:false, now, lastBackupAt:null, firstDataAt:now - 100 * day, snoozedUntil:null}).due, false);
    });
    test('aldrig taget backup: påmind efter 7 dage med data', () => {
        assert.equal(backupReminderDue({hasData:true, now, lastBackupAt:null, firstDataAt:now - 6 * day, snoozedUntil:null}).due, false);
        assert.equal(backupReminderDue({hasData:true, now, lastBackupAt:null, firstDataAt:now - 7 * day, snoozedUntil:null}).due, true);
    });
    test('seneste backup over 30 dage gammel', () => {
        const r = backupReminderDue({hasData:true, now, lastBackupAt:now - 31 * day, firstDataAt:null, snoozedUntil:null});
        assert.deepEqual(r, {due:true, daysSinceBackup:31});
        assert.equal(backupReminderDue({hasData:true, now, lastBackupAt:now - 29 * day, firstDataAt:null, snoozedUntil:null}).due, false);
    });
    test('udsættelse respekteres, indtil den udløber', () => {
        const base = {hasData:true, now, lastBackupAt:now - 60 * day, firstDataAt:null};
        assert.equal(backupReminderDue({...base, snoozedUntil: now + day}).due, false);
        assert.equal(backupReminderDue({...base, snoozedUntil: now - day}).due, true);
    });
    test('i en Safari-fane på iPhone mindes der efter 7 dage i stedet for 30', () => {
        const base = {hasData:true, now, firstDataAt:null, snoozedUntil:null, remindAfterDays: backupRemindDays(true)};
        assert.equal(backupRemindDays(true), 7);
        assert.equal(backupRemindDays(false), 30);
        assert.deepEqual(backupReminderDue({...base, lastBackupAt: now - 8 * day}), {due:true, daysSinceBackup:8});
        assert.equal(backupReminderDue({...base, lastBackupAt: now - 6 * day}).due, false);
        // Uden Safari er 8 dage ikke nok.
        assert.equal(backupReminderDue({...base, remindAfterDays: backupRemindDays(false), lastBackupAt: now - 8 * day}).due, false);
        // Udsættelsen gælder også her.
        assert.equal(backupReminderDue({...base, lastBackupAt: now - 8 * day, snoozedUntil: now + day}).due, false);
    });
});

describe('Safari på iPhone og iPad', () => {
    const IPHONE_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1';
    const IPHONE_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0.7204.156 Mobile/15E148 Safari/604.1';
    const IPHONE_FIREFOX = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/141.0 Mobile/15E148 Safari/605.1.15';
    const MAC_SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15';
    const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36';

    test('Safari i en fane på iPhone', () => {
        assert.equal(isIOSSafariTab({userAgent: IPHONE_SAFARI, platform: 'iPhone', maxTouchPoints: 5, standalone: false}), true);
    });
    test('iPad, der beder om computerudgaven, kalder sig Mac, men har touch', () => {
        const env = {userAgent: MAC_SAFARI, platform: 'MacIntel', maxTouchPoints: 5, standalone: false};
        assert.equal(isIOSDevice(env), true);
        assert.equal(isIOSSafariTab(env), true);
    });
    test('ikke i appen på hjemmeskærmen', () => {
        assert.equal(isIOSSafariTab({userAgent: IPHONE_SAFARI, platform: 'iPhone', maxTouchPoints: 5, standalone: true}), false);
    });
    test('ikke Chrome eller Firefox på iPhone, Safari på Mac eller Android', () => {
        assert.equal(isIOSSafariTab({userAgent: IPHONE_CHROME, platform: 'iPhone', maxTouchPoints: 5, standalone: false}), false);
        assert.equal(isIOSSafariTab({userAgent: IPHONE_FIREFOX, platform: 'iPhone', maxTouchPoints: 5, standalone: false}), false);
        assert.equal(isIOSSafariTab({userAgent: MAC_SAFARI, platform: 'MacIntel', maxTouchPoints: 0, standalone: false}), false);
        assert.equal(isIOSSafariTab({userAgent: ANDROID, platform: 'Linux armv8l', maxTouchPoints: 5, standalone: false}), false);
    });
    test('varig lagerplads: spørg én gang, og igen kun i den installerede app efter et nej', () => {
        assert.equal(shouldRequestPersist(null, false), true);
        assert.equal(shouldRequestPersist(null, true), true);
        assert.equal(shouldRequestPersist({granted: true, installed: false}, true), false);
        assert.equal(shouldRequestPersist({granted: false, installed: false}, false), false);
        assert.equal(shouldRequestPersist({granted: false, installed: false}, true), true);
        assert.equal(shouldRequestPersist({granted: false, installed: true}, true), false);
    });
});

describe('hentet backup tæller som backup', () => {
    const keys = ['budgetItems', 'netWorthHistory'], historyKeys = ['netWorthHistory'];
    const aug = {date:'2026-08-31', value:100}, sep = {date:'2026-09-30', value:110};
    const budget = {catBolig:[{label:'Husleje', amount:9000}]};
    test('alt på enheden findes i filen', () => {
        const incoming = {budgetItems: budget, netWorthHistory:[aug, sep]};
        assert.equal(fileCoversLocalData({result:{...incoming}, incoming, localTimes:{budgetItems:1, netWorthHistory:1}, keys, historyKeys}), true);
    });
    test('enheden har en dato, filen ikke har', () => {
        const incoming = {netWorthHistory:[sep]};
        assert.equal(fileCoversLocalData({result:{netWorthHistory:[aug, sep]}, incoming, localTimes:{netWorthHistory:1}, keys, historyKeys}), false);
    });
    test('samme dato med andre tal på enheden', () => {
        const incoming = {netWorthHistory:[{...sep, value:120}]};
        assert.equal(fileCoversLocalData({result:{netWorthHistory:[sep]}, incoming, localTimes:{netWorthHistory:1}, keys, historyKeys}), false);
    });
    test('en del, der kun findes på enheden', () => {
        assert.equal(fileCoversLocalData({result:{budgetItems: budget}, incoming:{}, localTimes:{budgetItems:1}, keys, historyKeys}), false);
    });
    test('standardværdier, brugeren aldrig har ændret, tæller ikke', () => {
        assert.equal(fileCoversLocalData({result:{budgetItems: budget}, incoming:{}, localTimes:{}, keys, historyKeys}), true);
    });
});

describe('nødopsparing', () => {
    test('måneder dækket', () => {
        assert.equal(emergencyFundMonths(90000, 30000), 3);
        assert.equal(emergencyFundMonths(-5000, 30000), 0);
        assert.equal(emergencyFundMonths(90000, 0), null);
    });
});

describe('faktisk afkast (XIRR)', () => {
    test('100 bliver til 110 på et år: 10 %', () => {
        approx(xirr([{date:'2025-01-01', amount:-100}, {date:'2026-01-01', amount:110}]), 0.10, 1e-9);
    });
    test('nutidsværdien er 0 ved den fundne rente, også med ekstra indskud', () => {
        const flows = [{date:'2024-01-01', amount:-10000}, {date:'2024-07-01', amount:-5000}, {date:'2025-03-15', amount:-2000}, {date:'2026-01-01', amount:19500}];
        const r = xirr(flows);
        const t0 = Date.parse('2024-01-01T00:00:00Z');
        const npv = flows.reduce((s, f) => s + f.amount / Math.pow(1 + r, (Date.parse(f.date + 'T00:00:00Z') - t0) / (365 * 24 * 3600 * 1000)), 0);
        approx(npv, 0, 1e-6);
        assert.ok(r > 0 && r < 0.2);
    });
    test('tab giver negativ rente', () => {
        assert.ok(xirr([{date:'2025-01-01', amount:-100}, {date:'2026-01-01', amount:80}]) < 0);
    });
    test('kan ikke bestemmes uden både ind- og udbetalinger', () => {
        assert.equal(xirr([{date:'2025-01-01', amount:-100}]), null);
        assert.equal(xirr([{date:'2025-01-01', amount:-100}, {date:'2026-01-01', amount:-10}]), null);
    });
    test('pengestrømme fra porteføljehistorik', () => {
        const h = [
            {date:'2025-01-31', portfolioValue:100000, deposit:5000},
            {date:'2025-02-28', portfolioValue:106000, deposit:3000},
            {date:'2025-03-31', portfolioValue:108000, deposit:0}
        ];
        assert.deepEqual(portfolioCashFlows(h), [
            {date:'2025-01-31', amount:-100000},
            {date:'2025-02-28', amount:-3000},
            {date:'2025-03-31', amount:108000}
        ]);
        assert.deepEqual(portfolioCashFlows(h.slice(0, 1)), []);
    });
});

describe('mål', () => {
    const h = [
        { date: '2025-09-30', value: 400000 },
        { date: '2026-03-31', value: 460000 },
        { date: '2026-09-30', value: 520000 }
    ];
    test('månedlig udvikling over det seneste år', () => {
        approx(monthlyTrend(h, 'value'), 120000 / (365 / 30.44), 1);
        assert.equal(monthlyTrend(h.slice(0, 1), 'value'), null);
        assert.equal(monthlyTrend([{ date: '2026-09-01', value: 1 }, { date: '2026-09-15', value: 2 }], 'value'), null);
    });
    test('kun det seneste år tæller med', () => {
        const old = [{ date: '2020-01-31', value: 0 }, ...h];
        approx(monthlyTrend(old, 'value'), monthlyTrend(h, 'value'), 1e-9);
    });
    test('fremdrift og krævet opsparing pr. måned', () => {
        const g = goalProgress({ target: 1000000, current: 520000, deadline: '2030-09-30', today: '2026-09-30', trend: 12000 });
        approx(g.pct, 0.52);
        assert.equal(g.remaining, 480000);
        assert.equal(g.reached, false);
        approx(g.neededPerMonth, 480000 / ((Date.parse('2030-09-30') - Date.parse('2026-09-30')) / (86400000 * 30.44)), 1e-6);
        assert.equal(g.onTrack, true);
        approx(g.monthsAtTrend, 40);
    });
    test('bag efter, når tempoet ikke rækker', () => {
        assert.equal(goalProgress({ target: 1000000, current: 520000, deadline: '2027-09-30', today: '2026-09-30', trend: 10000 }).onTrack, false);
    });
    test('nået mål og mål uden frist', () => {
        assert.deepEqual(goalProgress({ target: 100, current: 150, today: '2026-09-30' }),
            { pct: 1, remaining: 0, reached: true, monthsLeft: null, neededPerMonth: null, monthsAtTrend: null, onTrack: true });
        const noDeadline = goalProgress({ target: 100, current: 50, today: '2026-09-30', trend: null });
        assert.equal(noDeadline.onTrack, null);
        assert.equal(noDeadline.neededPerMonth, null);
    });
});

describe('regnestykker i talfelter', () => {
    const { parseAmount, isExpression } = calc;
    test('almindelige tal på dansk og med punktum', () => {
        assert.equal(parseAmount('1000'), 1000);
        assert.equal(parseAmount('1.000'), 1000);
        assert.equal(parseAmount('1.000.000'), 1000000);
        assert.equal(parseAmount('2,5'), 2.5);
        assert.equal(parseAmount('2.5'), 2.5);
        assert.equal(parseAmount('0.125'), 0.125);
        assert.equal(parseAmount('1.000,50'), 1000.5);
        assert.equal(parseAmount('12 500 kr.'), 12500);
        assert.equal(parseAmount('-300'), -300);
    });
    test('de fire regnearter med rigtig rækkefølge og parenteser', () => {
        assert.equal(parseAmount('12.500 + 3.200'), 15700);
        assert.equal(parseAmount('450*12'), 5400);
        assert.equal(parseAmount('100 + 200 * 3'), 700);
        assert.equal(parseAmount('(100 + 200) * 3'), 900);
        assert.equal(parseAmount('60000/12'), 5000);
        assert.equal(parseAmount('5.000 − 1.200'), 3800);
        assert.equal(parseAmount('3 × 2,5'), 7.5);
        assert.equal(parseAmount('0,1 + 0,2'), 0.3);
        assert.equal(parseAmount('10 - -5'), 15);
    });
    test('ugyldigt eller ufuldstændigt giver null', () => {
        for(const bad of ['', '   ', '100 +', '*5', '(1+2', '1+2)', 'abc', '10/0', '1,2,3', '1.2.3', '1.00,5', '5 5 +']){
            assert.equal(parseAmount(bad), null, bad);
        }
    });
    test('genkender regnestykker', () => {
        assert.equal(isExpression('100+200'), true);
        assert.equal(isExpression('(5)'), true);
        assert.equal(isExpression('-300'), false);
        assert.equal(isExpression('1.000,50'), false);
        assert.equal(isExpression('2.5'), false);
    });
});

describe('budget til download', () => {
    const groups = [{id:'behov', label:'Behov'}, {id:'onsker', label:'Ønsker'}, {id:'opsparing', label:'Opsparing'}];
    const frequencies = [{months:1, label:'pr. måned'}, {months:3, label:'pr. kvartal'}, {months:12, label:'pr. år'}];
    const categories = [
        {id:'catBolig', label:'Bolig', group:'behov'},
        {id:'catFritid', label:'Fritid', group:'onsker'},
        {id:'catOpsparing', label:'Opsparing', group:'opsparing'}
    ];
    const items = {
        catBolig: [{label:'Husleje', amount:9000, freq:1, id:'h1', fixed:true, fixedFrom:'2026-12'}, {label:'Ejendomsskat', amount:3000, freq:3}],
        catFritid: [{label:'', amount:1250.5}],
        catOpsparing: [{label:'Aktier', amount:3000, freq:1}]
    };

    test('én række pr. post med beløb pr. måned og pr. år', () => {
        const rows = calc.budgetExportRows({categories, groups, items, frequencies});
        assert.deepEqual(rows[0], ['Gruppe', 'Kategori', 'Post', 'Beløb (kr.)', 'Hvor ofte', 'Pr. måned (kr.)', 'Pr. år (kr.)', 'Fast udgift']);
        assert.deepEqual(rows[1], ['Behov', 'Bolig', 'Husleje', '9000', 'pr. måned', '9000', '108000', 'ja']);
        assert.deepEqual(rows[2], ['Behov', 'Bolig', 'Ejendomsskat', '3000', 'pr. kvartal', '1000', '12000', '']);
        assert.deepEqual(rows[3], ['Ønsker', 'Fritid', '(uden navn)', '1250,5', 'pr. måned', '1250,5', '15006', '']);
        assert.equal(rows.length, 1 + 4 + 1 + 1 + 3 + 1);
    });

    test('opsummering med 50/30/20 og penge tilbage, når beløbet er udfyldt', () => {
        const rows = calc.budgetExportRows({categories, groups, items, frequencies, total: 20000});
        const summary = rows.slice(rows.findIndex(r => r[0] === 'Opsummering'));
        const find = label => summary.find(r => r[0] === label);
        assert.deepEqual(find('Behov').slice(5), ['10000', '120000', csvShare(10000, 14250.5), 'højst 50 %']);
        assert.deepEqual(find('Samlet budget').slice(5, 7), ['14250,5', '171006']);
        assert.deepEqual(find('Penge tilbage').slice(5, 7), ['5749,5', '68994']);
        function csvShare(v, sum){ return calc.csvNumber(v / sum * 100); }
    });

    test('et tomt budget giver kun overskrift og opsummering', () => {
        const rows = calc.budgetExportRows({categories, groups, items:{}, frequencies});
        assert.equal(rows.length, 1 + 1 + 1 + 3 + 1);
        assert.equal(rows.find(r => r[0] === 'Penge tilbage'), undefined);
    });
});

describe('lavine mod snebold', () => {
    const run = (debts, s) => calc.simulateDebtPayoff(debts, 1000, s);
    test('samme rækkefølge giver præcis det samme', () => {
        const debts = [{name:'Kreditkort', balance:15000, rate:0.22, minPayment:500}, {name:'Billån', balance:60000, rate:0.065, minPayment:1500}];
        const c = calc.compareDebtStrategies(run(debts, 'avalanche'), run(debts, 'snowball'));
        assert.equal(c.identical, true);
    });
    test('forskellig rækkefølge: lavine er billigst, snebold giver den første sejr', () => {
        const debts = [{name:'Kreditkort', balance:25000, rate:0.22, minPayment:600}, {name:'Forbrugslån', balance:8000, rate:0.12, minPayment:300}, {name:'Billån', balance:60000, rate:0.065, minPayment:1500}];
        const c = calc.compareDebtStrategies(run(debts, 'avalanche'), run(debts, 'snowball'));
        assert.equal(c.identical, false);
        assert.ok(c.interestSaved > 800 && c.interestSaved < 1000, String(c.interestSaved));
        assert.equal(c.monthsSaved, 1);
        assert.deepEqual([c.firstSnowball.name, c.firstSnowball.month], ['Forbrugslån', 7]);
        assert.deepEqual([c.firstAvalanche.name, c.firstAvalanche.month], ['Kreditkort', 19]);
    });
    test('ingen sammenligning, hvis gælden aldrig bliver betalt ud', () => {
        const debts = [{name:'Lån', balance:100000, rate:0.2, minPayment:100}];
        assert.equal(calc.compareDebtStrategies(calc.simulateDebtPayoff(debts, 0, 'avalanche'), calc.simulateDebtPayoff(debts, 0, 'snowball')), null);
    });
});

describe('formuetal: felterne eller seneste datapunkt', () => {
    const history = [
        {date:'2026-08-31', value:520000, liquid:320000, netCatKontanter:110000, netCatAktier:210000, netCatPension:230000, netCatFrivaerdi:0, netCatAndet:0, debt:30000},
        {date:'2026-07-31', value:500000, liquid:300000, netCatKontanter:100000, netCatAktier:200000, netCatPension:200000, netCatFrivaerdi:0, netCatAndet:0, debt:0}
    ];
    const zero = {netCatKontanter:0, netCatAktier:0, netCatPension:0, netCatFrivaerdi:0, netCatAndet:0, debt:0};

    test('tomme felter bruger det seneste datapunkt', () => {
        const f = calc.pickNetWorthFigures(zero, history);
        assert.equal(f.fromSnapshot, true);
        assert.equal(f.date, '2026-08-31');
        assert.equal(f.netCatAktier, 210000);
        assert.equal(f.value, 520000);
        assert.equal(f.liquid, 320000);
        assert.equal(f.assets, 550000);
    });
    test('udfyldte felter vinder, også hvis kun gælden er udfyldt', () => {
        const f = calc.pickNetWorthFigures({...zero, netCatAktier:50000}, history);
        assert.equal(f.fromSnapshot, false);
        assert.equal(f.value, 50000);
        assert.equal(calc.pickNetWorthFigures({...zero, debt:1000}, history).value, -1000);
    });
    test('uden historik er det bare felterne', () => {
        const f = calc.pickNetWorthFigures(zero, []);
        assert.equal(f.fromSnapshot, false);
        assert.equal(f.value, 0);
    });
    test('ældre datapunkter med kun value virker også', () => {
        const f = calc.pickNetWorthFigures(zero, [{date:'2025-12-31', value:400000}]);
        assert.equal(f.value, 400000);
        assert.equal(f.liquid, 0);
    });
});

describe('påmindelse om månedsstatus', () => {
    const r = (today, latestSaved, extra = {}) => calc.monthlyStatusReminder({today, latestSaved, ...extra});
    test('de sidste tre dage af måneden, hvis der ikke er gemt noget i månedens sidste uge', () => {
        assert.deepEqual(r('2026-09-28', '2026-08-31'), {due:true, snoozed:false, month:'2026-09', suggestedDate:'2026-09-28'});
        assert.equal(r('2026-09-27', '2026-08-31').due, false);            // 30-dages måned: fra den 28.
        assert.equal(r('2026-09-29', '2026-09-24').due, false);            // gemt i sidste uge
        assert.equal(r('2026-09-29', '2026-09-23').due, true);
    });
    test('til og med den 10. i næste måned, med månedens sidste dag som forslag', () => {
        assert.deepEqual(r('2026-10-04', '2026-08-31'), {due:true, snoozed:false, month:'2026-09', suggestedDate:'2026-09-30'});
        assert.equal(r('2026-10-10', '2026-08-31').due, true);
        assert.equal(r('2026-10-11', '2026-08-31').due, false);
        assert.equal(r('2026-10-02', '2026-10-01').due, false);            // allerede gemt i starten af måneden
        assert.deepEqual(r('2027-01-05', '2026-11-30'), {due:true, snoozed:false, month:'2026-12', suggestedDate:'2026-12-31'});
        assert.equal(r('2028-02-27', '2028-01-31').due, true);             // skudår: 29 dage
    });
    test('ikke for nye brugere eller når den er slået fra; "Ikke nu" udsætter den til i morgen', () => {
        assert.equal(r('2026-09-30', null).due, false);
        const snoozed = r('2026-09-30', '2026-08-31', {snoozedOn:'2026-09-30'});
        assert.deepEqual([snoozed.due, snoozed.snoozed], [false, true]);
        assert.deepEqual([r('2026-10-01', '2026-08-31', {snoozedOn:'2026-09-30'}).due, r('2026-10-01', '2026-08-31', {snoozedOn:'2026-09-30'}).snoozed], [true, false]);
        assert.equal(r('2026-10-01', '2026-10-01', {snoozedOn:'2026-09-30'}).snoozed, false);   // gemt: intet at udsætte
        assert.equal(r('2026-09-30', '2026-08-31', {enabled:false}).due, false);
    });
});

describe('gældsafvikling: rente betalt over tid', () => {
    test('interestPaid vokser måned for måned og ender i den samlede rente', () => {
        const debts = [{name:'Kreditkort', balance:60000, rate:0.24, minPayment:1500}, {name:'Afbetaling', balance:4000, rate:0, minPayment:400},
            {name:'SU-lån', balance:10000, rate:0.04, minPayment:300}, {name:'Billån', balance:40000, rate:0.07, minPayment:1000}];
        const a = calc.simulateDebtPayoff(debts, 1000, 'avalanche');
        const s = calc.simulateDebtPayoff(debts, 1000, 'snowball');
        assert.equal(a.interestPaid.length, a.balances.length);
        assert.equal(a.interestPaid[0], 0);
        assert.ok(a.interestPaid.every((v, i) => i === 0 || v >= a.interestPaid[i - 1]));
        assert.equal(a.interestPaid.at(-1), a.totalInterest);
        // Standardlånene er valgt, så forskellen er tydelig: snebold koster over 9.000 kr. mere.
        assert.ok(s.totalInterest - a.totalInterest > 9000);
        assert.equal(s.payoff[0].name, 'Afbetaling');
        assert.equal(a.payoff.find(p => p.name === 'Kreditkort').month < s.payoff.find(p => p.name === 'Kreditkort').month, true);
    });
});

describe('synkronisering mellem enheder', () => {
    const keys = ['netWorthHistory', 'budgetItems', 'netWorthGoals', 'debtPayoffData'];
    const historyKeys = ['netWorthHistory'];
    const local = {
        netWorthHistory: [{date:'2026-07-31', value:100}, {date:'2026-08-31', value:200}],
        budgetItems: {catBolig:[{label:'Husleje', amount:9000}]},
        netWorthGoals: [{id:'g1', name:'Mål'}]
    };
    const incoming = {
        netWorthHistory: [{date:'2026-08-31', value:250}, {date:'2026-09-30', value:300}],
        budgetItems: {catBolig:[{label:'Husleje', amount:9500}]},
        netWorthGoals: [{id:'g1', name:'Mål'}],
        debtPayoffData: {extra:500, debts:[]}
    };

    test('planen viser nye datoer, konflikter, forskelle og dele, der kun findes ét sted', () => {
        const plan = calc.planSync({local, incoming, keys, historyKeys, localTimes:{budgetItems:1000}, incomingTimes:{budgetItems:2000}});
        const byKey = Object.fromEntries(plan.map(p => [p.key, p]));
        assert.deepEqual(byKey.netWorthHistory, {key:'netWorthHistory', kind:'history', newer:null, dates:['2026-09-30'], conflicts:['2026-08-31']});
        assert.deepEqual(byKey.budgetItems, {key:'budgetItems', kind:'differs', newer:'incoming'});
        assert.equal(byKey.netWorthGoals.kind, 'same');
        assert.equal(byKey.debtPayoffData.kind, 'added');
    });

    test('historikker flettes - ingen dato går tabt - og valget afgør konflikterne', () => {
        const plan = calc.planSync({local, incoming, keys, historyKeys});
        const keepMine = calc.applySync(plan, local, incoming, {netWorthHistory:'local', budgetItems:'local'});
        assert.deepEqual(keepMine.changes.netWorthHistory.map(h => [h.date, h.value]), [['2026-07-31', 100], ['2026-08-31', 200], ['2026-09-30', 300]]);
        assert.equal(keepMine.changes.budgetItems, undefined);            // mine beholdes: intet skrives
        assert.deepEqual(keepMine.changes.debtPayoffData, {extra:500, debts:[]});
        const takeFile = calc.applySync(plan, local, incoming, {netWorthHistory:'incoming', budgetItems:'incoming'});
        assert.equal(takeFile.changes.netWorthHistory.find(h => h.date === '2026-08-31').value, 250);
        assert.equal(takeFile.changes.budgetItems.catBolig[0].amount, 9500);
    });

    test('uden valg bruges den senest ændrede, og ellers filens', () => {
        const plan = calc.planSync({local, incoming, keys, historyKeys, localTimes:{budgetItems:5000}, incomingTimes:{budgetItems:2000}});
        assert.equal(calc.applySync(plan, local, incoming).changes.budgetItems, undefined);   // denne enheds er nyere
        const unknown = calc.planSync({local, incoming, keys, historyKeys});
        assert.equal(calc.applySync(unknown, local, incoming).changes.budgetItems.catBolig[0].amount, 9500);
    });

    test('dele, der kun findes på denne enhed, røres ikke', () => {
        const plan = calc.planSync({local:{netWorthGoals:[{id:'x'}]}, incoming:{}, keys, historyKeys});
        assert.equal(plan.find(p => p.key === 'netWorthGoals').kind, 'onlyLocal');
        assert.deepEqual(calc.applySync(plan, {netWorthGoals:[{id:'x'}]}, {}).changes, {});
    });
});

describe('ændringer mellem datapunkter', () => {
    const nw = [
        {date:'2026-08-31', value:520000}, {date:'2026-06-30', value:480000},
        {date:'2026-07-31', value:500000}, {date:'2026-10-31', value:510000}
    ];
    test('formue: ændringen fra punkt til punkt, i datorækkefølge', () => {
        const c = calc.periodChanges(nw, h => h.value);
        assert.deepEqual(c.map(x => [x.from, x.to, x.change]), [
            ['2026-06-30', '2026-07-31', 20000], ['2026-07-31', '2026-08-31', 20000], ['2026-08-31', '2026-10-31', -10000]]);
        assert.equal(c[0].gain, 20000);
        assert.equal(Math.round(c[0].pct * 1000) / 10, 4.2);
        assert.equal(c[2].days, 61);
    });
    test('portefølje: indskud trækkes fra, så afkastet ikke forveksles med opsparing', () => {
        const pt = [{date:'2026-07-31', portfolioValue:200000, deposit:190000}, {date:'2026-08-31', portfolioValue:230000, deposit:25000},
            {date:'2026-09-30', portfolioValue:240000, deposit:0}];
        const c = calc.periodChanges(pt, h => h.portfolioValue, h => h.deposit);
        assert.deepEqual(c.map(x => [x.change, x.gain]), [[30000, 5000], [10000, 10000]]);
        assert.deepEqual(calc.bestPeriods(c).map(x => x.to), ['2026-09-30', '2026-08-31']);   // rangeret efter afkast
    });
    test('bedste perioder: højst tre, kun stigninger, og tomt med under to punkter', () => {
        const many = Array.from({length: 6}, (_, i) => ({date:`2026-0${i + 1}-28`, value:[100, 300, 250, 900, 950, 1000][i]}));
        const best = calc.bestPeriods(calc.periodChanges(many, h => h.value));
        assert.deepEqual(best.map(b => b.gain), [650, 200, 50]);
        assert.deepEqual(calc.periodChanges([{date:'2026-01-01', value:1}], h => h.value), []);
        assert.equal(calc.periodChanges([{date:'2026-01-01', value:0}, {date:'2026-02-01', value:100}], h => h.value)[0].pct, null);
    });
});

describe('år for år og prognose', () => {
    test('addMonthsIso: månedsskridt, også over årsskifte og ved månedens slutning', () => {
        assert.equal(calc.addMonthsIso('2026-09-30', 1), '2026-10-30');
        assert.equal(calc.addMonthsIso('2026-01-31', 1), '2026-02-28');
        assert.equal(calc.addMonthsIso('2026-11-15', 3), '2027-02-15');
        assert.equal(calc.addMonthsIso('2026-09-30', 24), '2028-09-30');
    });
    test('periodevælger: kun perioder, der er kortere end dataene', () => {
        assert.deepEqual(calc.periodChoices('2022-08-28', '2026-09-28'), [1, 3]);          // godt 4 år
        assert.deepEqual(calc.periodChoices('2016-01-31', '2026-09-30'), [1, 3, 5, 10]);   // 10 år og 8 mdr.
        assert.deepEqual(calc.periodChoices('2025-09-30', '2026-09-30'), []);              // præcis 1 år = "Alt"
        assert.deepEqual(calc.periodChoices('2026-09-30', '2026-09-30'), []);
    });
    test('formue: året starter ved sidste punkt før 1. januar, nyeste år først', () => {
        const h = [{date:'2025-06-30', value:300000}, {date:'2025-12-31', value:400000}, {date:'2026-03-31', value:420000}, {date:'2026-09-30', value:500000}];
        const [y26, y25] = calc.yearSummary(h, x => x.value);
        assert.deepEqual([y26.year, y26.startDate, y26.start, y26.end, y26.change, y26.fromPreviousYear], [2026, '2025-12-31', 400000, 500000, 100000, true]);
        assert.equal(Math.round(y26.pct * 1000) / 10, 25);
        assert.deepEqual([y25.year, y25.startDate, y25.change, y25.fromPreviousYear], [2025, '2025-06-30', 100000, false]);
    });
    test('portefølje: indskud trækkes fra afkastet og tæller halvt i procenten', () => {
        const h = [{date:'2025-12-31', portfolioValue:100000, deposit:100000},
            {date:'2026-06-30', portfolioValue:130000, deposit:20000}, {date:'2026-12-31', portfolioValue:140000, deposit:0}];
        const [y] = calc.yearSummary(h, x => x.portfolioValue, x => x.deposit);
        assert.deepEqual([y.change, y.flows, y.gain], [40000, 20000, 20000]);
        assert.equal(Math.round(y.pct * 1000) / 10, 18.2);     // 20.000 / (100.000 + 10.000)
    });
    test('et år med kun ét punkt og intet før vises ikke', () => {
        assert.deepEqual(calc.yearSummary([{date:'2026-05-31', value:1}], x => x.value), []);
    });
    test('prognose: tempoet det seneste år fortsat, og hvornår et beløb nås', () => {
        const h = [{date:'2025-09-30', value:400000}, {date:'2026-09-30', value:520000}];
        const p = calc.projectTrend(h, 'value', 24);
        assert.equal(Math.round(p.trend), 10008);                 // 120.000 over 365 dage ≈ 11,99 mdr.
        assert.equal(p.to.date, '2028-09-30');
        assert.equal(calc.projectionReaches(p, 600000), '2027-05-30');   // 80.000 / 10.008 ≈ 8 mdr.
        assert.equal(calc.projectionReaches(p, 500000), null);     // allerede nået
        assert.equal(calc.projectionReaches({...p, trend:-1000}, 600000), null);
        assert.equal(calc.projectTrend([{date:'2026-09-30', value:1}], 'value'), null);
    });
});

describe('Månedsoverblik', () => {
    const h = [
        {date:'2025-11-30', value:400000, netCatPension:100000, debt:20000},
        {date:'2025-12-31', value:410000, netCatPension:102000, debt:19000},
        {date:'2026-01-31', value:420000, netCatPension:104000, debt:18000},
        {date:'2026-03-31', value:445000, netCatPension:108000, debt:16000}
    ];
    test('en måned regnes fra den forrige månedsstatus, også hen over et hul', () => {
        const b = calc.periodBounds(h, 2026, 3);
        assert.deepEqual([b.start.date, b.end.date], ['2026-01-31', '2026-03-31']);
        const [nw, pension, debt] = calc.periodRows(b, ['value', 'netCatPension', 'debt']);
        assert.deepEqual([nw.start, nw.end, nw.change], [420000, 445000, 25000]);
        assert.equal(Math.round(pension.pct * 1000) / 10, 3.8);           // 4.000 / 104.000
        assert.equal(debt.change, -2000);
    });
    test('et helt år regnes fra sidste status før 1. januar, ellers fra årets første', () => {
        assert.deepEqual(Object.values(calc.periodBounds(h, 2026, null)).map(x => x.date), ['2025-12-31', '2026-03-31']);
        assert.deepEqual(Object.values(calc.periodBounds(h, 2025, null)).map(x => x.date), ['2025-11-30', '2025-12-31']);
    });
    test('første måned har intet at sammenligne med, og en måned uden status giver null', () => {
        const b = calc.periodBounds(h, 2025, 11);
        assert.equal(b.start, null);
        assert.deepEqual(calc.periodRows(b, ['value'])[0], {key:'value', start:null, end:400000, change:null, pct:null});
        assert.equal(calc.periodBounds(h, 2026, 2), null);
    });
    test('porteføljens afkast trækker egne indskud fra og tæller udbytte', () => {
        const pt = [
            {date:'2026-07-31', portfolioValue:100000, deposit:100000},
            {date:'2026-08-31', portfolioValue:106000, deposit:3000, dividend:500},
            {date:'2026-09-30', portfolioValue:110000, deposit:2000}
        ];
        const r = calc.periodReturn(pt, 2026, 9);
        assert.deepEqual([r.change, r.flows, r.gain, r.dividends], [4000, 2000, 2000, 0]);
        const y = calc.periodReturn(pt, 2026, null);
        assert.deepEqual([y.startDate, y.flows, y.gain, y.dividends], ['2026-07-31', 5000, 5000, 500]);
        assert.equal(calc.periodReturn(pt, 2026, 7), null);
    });
    test('dit år i tal: årets ændring, bedste og værste måned (et hul tæller som flere måneder)', () => {
        const y = calc.yearInNumbers(h, [], 2026);
        assert.deepEqual([y.from, y.to, y.statuses, y.change, y.steps, y.ups], ['2025-12-31', '2026-03-31', 2, 35000, 2, 2]);
        assert.deepEqual([y.best.from, y.best.to, y.best.change, y.best.months], ['2026-01-31', '2026-03-31', 25000, 2]);
        assert.deepEqual([y.worst.to, y.worst.change, y.worst.months], ['2026-01-31', 10000, 1]);
        assert.equal(y.portfolio, null);
        assert.equal(calc.yearInNumbers(h.slice(0, 1), [], 2025), null);
        assert.equal(calc.monthSpan('2025-12-31', '2026-03-31'), 3);
    });
    test('vælgerne: år med nyeste først og årets måneder i rækkefølge', () => {
        assert.deepEqual(calc.periodOptions(h), {years:[2026, 2025], months:{2026:[1, 3], 2025:[11, 12]}});
    });
});

describe('nøgletal på Oversigt', () => {
    test('porteføljens samlede tal svarer til trackerens kort', () => {
        const pt = [
            {date:'2025-12-31', portfolioValue:100000, deposit:100000, traded:95000, dividend:0},
            {date:'2026-06-30', portfolioValue:130000, deposit:20000, traded:20000, dividend:800},
            {date:'2026-09-30', portfolioValue:140000, deposit:0, traded:-5000, dividend:1200}
        ];
        const t = calc.portfolioTotals(pt, 2026);
        assert.deepEqual([t.value, t.invested, t.deposits, t.gain, t.dividends, t.dividendsThisYear], [140000, 110000, 120000, 20000, 2000, 2000]);
        assert.equal(Math.round(t.gainPct * 1000) / 10, 16.7);
        assert.equal(calc.portfolioTotals([]), null);
    });
    test('FIRE: 25 × årligt forbrug ved 4 %-reglen, og hvor langt formuen rækker', () => {
        const f = calc.fireProgress({wealth: 900000, monthlyExpenses: 15000});
        assert.deepEqual([f.target, f.pct, f.remaining, f.reached], [4500000, 0.2, 3600000, false]);
        assert.equal(calc.fireProgress({wealth: 5000000, monthlyExpenses: 15000}).reached, true);
        assert.equal(calc.fireProgress({wealth: -20000, monthlyExpenses: 15000}).pct, 0);
        assert.equal(calc.fireProgress({wealth: 900000, monthlyExpenses: 0}), null);
    });
    test('ændringen det seneste år, eller siden første punkt med mindre data', () => {
        const h = [{date:'2025-06-30', value:300000}, {date:'2025-09-30', value:400000}, {date:'2026-09-30', value:500000}];
        const r = calc.recentChange(h, 'value');
        assert.deepEqual([r.from, r.change, r.fullYear], ['2025-09-30', 100000, true]);
        assert.equal(r.pct, 0.25);
        const short = calc.recentChange(h.slice(0, 2), 'value');
        assert.deepEqual([short.from, short.change, short.fullYear], ['2025-06-30', 100000, false]);
        assert.equal(calc.recentChange(h.slice(0, 1), 'value'), null);
    });
});

describe('skattegrænse for aktieindkomst', () => {
    test('gevinst minus tab plus udbytte og lagergevinst, 27 % under grænsen og 42 % over', () => {
        const L = calc.TAX_LIMIT_27;
        const under = calc.taxLimitStatus({realizedGains: 50000, realizedLosses: 10000, dividends: 5000, lagerGains: 5000});
        assert.deepEqual([under.amount, under.room, under.above], [50000, L - 50000, 0]);
        assert.equal(Math.round(under.tax), 13500);                       // 27 % af 50.000
        const over = calc.taxLimitStatus({realizedGains: L + 20000});
        assert.deepEqual([over.room, over.above], [0, 20000]);
        assert.equal(Math.round(over.tax), Math.round(L * 0.27 + 20000 * 0.42));
        assert.equal(calc.taxLimitStatus({realizedGains: L + 20000, married: true}).above, 0);   // dobbelt grænse
        const loss = calc.taxLimitStatus({realizedGains: 10000, realizedLosses: 25000});
        assert.deepEqual([loss.tax, loss.loss, loss.room], [0, 15000, L]);
    });
});

describe('kalenderpåmindelse', () => {
    test('en .ics med en gentagelse den sidste dag i hver måned kl. 19', () => {
        const ics = calc.monthlyReminderIcs({today: '2026-10-04', now: new Date('2026-10-04T10:00:00Z'), url: 'https://example.dk/'});
        assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
        assert.match(ics, /DTSTART:20261031T190000\r\n/);
        assert.match(ics, /RRULE:FREQ=MONTHLY;BYMONTHDAY=-1\r\n/);
        assert.match(ics, /DTSTAMP:20261004T100000Z\r\n/);
        assert.match(ics, /BEGIN:VALARM/);
        assert.match(ics, /DESCRIPTION:.*komplet: https:\/\/example.dk\//);
        assert.match(calc.monthlyReminderIcs({today: '2028-02-10', now: new Date(), url: ''}), /DTSTART:20280229T190000/);   // skudår
    });
});

describe('savingsVsReturns', () => {
    const nw = (date, value) => ({date, value});
    const pt = (date, portfolioValue, deposit = 0) => ({date, portfolioValue, deposit});
    const nwH = [nw('2025-12-31', 400000), nw('2026-06-30', 470000), nw('2026-12-31', 520000)];
    const ptH = [pt('2025-12-31', 200000), pt('2026-06-30', 250000, 24000), pt('2026-12-31', 300000, 24000)];
    test('deler årets stigning i afkast (værdi minus indskud) og resten', () => {
        // Porteføljen: +100.000 i værdi, heraf 48.000 indskud -> 52.000 afkast. Formuen: +120.000.
        assert.deepEqual(calc.savingsVsReturns(nwH, ptH, 2026, null), {from: '2025-12-31', to: '2026-12-31', change: 120000, returns: 52000, savings: 68000});
    });
    test('en måned', () => {
        assert.deepEqual(calc.savingsVsReturns(nwH, ptH, 2026, 12), {from: '2026-06-30', to: '2026-12-31', change: 50000, returns: 26000, savings: 24000});
    });
    test('et fald i markedet kan trække ned, mens opsparingen trækker op', () => {
        const down = [pt('2025-12-31', 200000), pt('2026-12-31', 190000, 20000)];
        assert.deepEqual(calc.savingsVsReturns([nw('2025-12-31', 400000), nw('2026-12-31', 405000)], down, 2026, null),
            {from: '2025-12-31', to: '2026-12-31', change: 5000, returns: -30000, savings: 35000});
    });
    test('kun når porteføljen har punkter på de samme datoer', () => {
        assert.equal(calc.savingsVsReturns(nwH, [pt('2026-01-15', 1), pt('2026-12-31', 2)], 2026, null), null);
        assert.equal(calc.savingsVsReturns(nwH, [], 2026, null), null);
        assert.equal(calc.savingsVsReturns([nw('2026-12-31', 1)], ptH, 2026, null), null);   // intet at sammenligne med
    });
});

describe('guidedStatusKeys', () => {
    const fields = [{key: 'bank'}, {key: 'physical'}, {key: 'depotCash'}, {key: 'stocks'}, {key: 'traded', flow: true}, {key: 'dividend', flow: true}, {key: 'homeEquity'}, {key: 'debt'}];
    const zero = {traded: 0, dividend: 0};
    test('springer saldi over, der var 0 sidst og stadig er 0', () => {
        const last = {bank: 50000, physical: 0, depotCash: 0, stocks: 100000, homeEquity: 0, debt: 20000};
        assert.deepEqual(calc.guidedStatusKeys(fields, last, {...last, ...zero}, true), ['bank', 'stocks', 'traded', 'dividend', 'debt']);
    });
    test('uden aktiedepot springes handler og udbytte også over', () => {
        const last = {bank: 50000, physical: 0, depotCash: 0, stocks: 0, homeEquity: 0, debt: 0};
        assert.deepEqual(calc.guidedStatusKeys(fields, last, {...last, ...zero}, true), ['bank']);
    });
    test('et tal på datoen, der rettes, spørges der altid om', () => {
        const last = {bank: 50000, physical: 0, depotCash: 0, stocks: 0, homeEquity: 0, debt: 0};
        assert.deepEqual(calc.guidedStatusKeys(fields, last, {...last, physical: 500, dividend: 200}, true), ['bank', 'physical', 'dividend']);
    });
    test('første gang spørges der om alt', () => {
        assert.equal(calc.guidedStatusKeys(fields, {}, {}, false).length, fields.length);
    });
});

describe('goalPace', () => {
    const today = '2026-10-15';
    test('i dit tempo: antal måneder til målet, og om det er før fristen', () => {
        assert.deepEqual(calc.goalPace({target: 1000000, current: 600000, today, trend: 10000}), {kind: 'eta', months: 40, onTrack: null});
        assert.deepEqual(calc.goalPace({target: 1000000, current: 600000, today, trend: 10000, deadline: '2030-12-31'}), {kind: 'eta', months: 40, onTrack: true});
        assert.deepEqual(calc.goalPace({target: 1000000, current: 600000, today, trend: 10000, deadline: '2027-12-31'}), {kind: 'eta', months: 40, onTrack: false});
        assert.equal(calc.goalPace({target: 1000, current: 999, today, trend: 7}).months, 1);   // en del af en måned tæller som en hel
    });
    test('nået, ingen fremgang eller for få statusser', () => {
        assert.deepEqual(calc.goalPace({target: 100, current: 100, today, trend: null}), {kind: 'reached'});
        assert.deepEqual(calc.goalPace({target: 100, current: 50, today, trend: 0}), {kind: 'noProgress'});
        assert.deepEqual(calc.goalPace({target: 100, current: 50, today, trend: -5}), {kind: 'noProgress'});
        assert.deepEqual(calc.goalPace({target: 100, current: 50, today, trend: null}), {kind: 'noTrend'});
    });
});

describe('yearReviewYear', () => {
    test('i januar ser kortet tilbage på det forrige år', () => {
        assert.equal(calc.yearReviewYear('2027-01-01', null), 2026);
        assert.equal(calc.yearReviewYear('2027-01-31', '2025'), 2026);
    });
    test('ikke uden for januar, og ikke når kortet er lukket for året', () => {
        assert.equal(calc.yearReviewYear('2027-02-01', null), null);
        assert.equal(calc.yearReviewYear('2026-12-31', null), null);
        assert.equal(calc.yearReviewYear('2027-01-10', '2026'), null);
    });
});

describe('unseenNews', () => {
    const news = [{date: '2026-10-14'}, {date: '2026-10-09'}, {date: '2026-10-04'}];
    test('viser de nyheder, der er kommet siden sidst', () => {
        assert.deepEqual(calc.unseenNews(news, '2026-10-04', true), news.slice(0, 2));
        assert.deepEqual(calc.unseenNews(news, '2026-10-14', true), []);
    });
    test('en ny bruger får ingen besked; en gammel bruger, der aldrig har set listen, får den nyeste', () => {
        assert.deepEqual(calc.unseenNews(news, null, false), []);
        assert.deepEqual(calc.unseenNews(news, null, true), [news[0]]);
        assert.deepEqual(calc.unseenNews([], null, true), []);
    });
});

describe('normalizeOverviewLayout', () => {
    test('giver standardvalget uden gemt valg', () => {
        assert.deepEqual(calc.normalizeOverviewLayout(null), {hidden: [], order: null});
        assert.deepEqual(calc.normalizeOverviewLayout({hidden: 'x', order: 7}), {hidden: [], order: null});
    });
    test('fjerner ukendte og dobbelte kort og sætter manglende bagest', () => {
        assert.deepEqual(calc.normalizeOverviewLayout({hidden: ['tools', 'gammel', 'tools'], order: ['goals', 'kpis', 'gammel', 'goals']}),
            {hidden: ['tools'], order: ['goals', 'kpis', 'spend', 'chart', 'split', 'next', 'tools']});
    });
    test('et nyt kort (Denne måned) kommer bagest i en rækkefølge, der er gemt før', () => {
        const saved = ['tools', 'kpis', 'chart', 'split', 'goals', 'next'];
        assert.deepEqual(calc.normalizeOverviewLayout({hidden: [], order: saved}).order, saved.concat('spend'));
    });
    test('viser altid mindst ét kort', () => {
        assert.deepEqual(calc.normalizeOverviewLayout({hidden: calc.OVERVIEW_SECTIONS.slice()}).hidden, []);
    });
});

describe('moveInList', () => {
    test('flytter op og ned og står stille i kanten', () => {
        assert.deepEqual(calc.moveInList(['a', 'b', 'c'], 'b', -1), ['b', 'a', 'c']);
        assert.deepEqual(calc.moveInList(['a', 'b', 'c'], 'b', 1), ['a', 'c', 'b']);
        assert.deepEqual(calc.moveInList(['a', 'b', 'c'], 'a', -1), ['a', 'b', 'c']);
        assert.deepEqual(calc.moveInList(['a', 'b', 'c'], 'c', 1), ['a', 'b', 'c']);
        assert.deepEqual(calc.moveInList(['a', 'b'], 'x', 1), ['a', 'b']);
    });
});

describe('containsAmount', () => {
    test('finder beløb med tusindtalspunktum, "kr." og "mio."', () => {
        for(const t of ['605.853 kr.', '+6.439 kr. siden 31. aug.', '86 kr. tilbage', '1.250.000', '−40.000', '1,2 mio. kr.', 'Du kan realisere 23.400 kr. mere'])
            assert.equal(calc.containsAmount(t), true, t);
    });
    test('datoer, årstal, procenter og små tal er ikke beløb', () => {
        for(const t of ['28. sep. 2026', 'Seneste månedsstatus 28. sep. 2026', '2026', '+41,2 %', '45 %', 'Kort 1', '6,5 %', '2 mdr.', 'Din alder 30', '28.09.2026'])
            assert.equal(calc.containsAmount(t), false, t);
    });
});

describe('appVersionOf', () => {
    test('læser versionsnummeret fra index.html, og null uden et', () => {
        assert.equal(calc.appVersionOf('<head><meta name="app-version" content="1a2b3c4d"></head>'), '1a2b3c4d');
        assert.equal(calc.appVersionOf('<head><meta name="app-version" content=""></head>'), null);
        assert.equal(calc.appVersionOf('<html></html>'), null);
    });
});

describe('monthlyStatusSummary', () => {
    const h = (date, value) => ({date, value});
    const history = [h('2025-11-30', 400000), h('2025-12-31', 410000), h('2026-01-31', 405000),
        h('2026-02-28', 420000), h('2026-03-31', 428000), h('2026-04-30', 440000)];

    test('ændringen siden forrige status, placering blandt årets måneder og måneder i træk', () => {
        // 2026: jan −5.000, feb +15.000, mar +8.000, apr +12.000 → april er nr. 2 af 4.
        assert.deepEqual(calc.monthlyStatusSummary(history, '2026-04-30'),
            {first: false, change: 12000, from: '2026-03-31', months: 1, rank: 2, of: 4, streak: 6});
        assert.equal(calc.monthlyStatusSummary(history, '2026-02-28').rank, 1);
        assert.equal(calc.monthlyStatusSummary(history, '2026-01-31').rank, 4);
        // Januars skridt fra december tæller med i året (som i Månedsoverblik).
        assert.equal(calc.monthlyStatusSummary(history, '2026-01-31').from, '2025-12-31');
    });

    test('den første status, en manglende måned og flere statusser i samme måned', () => {
        assert.deepEqual(calc.monthlyStatusSummary([h('2026-04-30', 100)], '2026-04-30'),
            {first: true, change: 0, from: null, months: 0, rank: null, of: 0, streak: 1});
        const gap = [h('2026-01-31', 100), h('2026-02-28', 200), h('2026-04-30', 260)];
        const april = calc.monthlyStatusSummary(gap, '2026-04-30');
        assert.equal(april.months, 2);
        assert.equal(april.streak, 1);                     // marts mangler, så rækken starter forfra
        const twice = [h('2026-03-31', 100), h('2026-04-15', 150), h('2026-04-30', 170)];
        assert.equal(calc.monthlyStatusSummary(twice, '2026-04-30').streak, 2);   // april tæller én gang
        assert.equal(calc.monthlyStatusSummary(twice, '2026-05-31'), null);
    });
});

describe('cleanNote', () => {
    test('rydder mellemrum op, og en lang note kortes til 60 tegn', () => {
        assert.equal(calc.cleanNote('  Bonus   fra   arbejdet \n'), 'Bonus fra arbejdet');
        assert.equal(calc.cleanNote(''), '');
        assert.equal(calc.cleanNote(null), '');
        assert.equal(calc.cleanNote('x'.repeat(80)).length, calc.NOTE_MAX_LENGTH);
    });
});

describe('suspiciousAmounts', () => {
    const keys = ['bank', 'pension', 'debt', 'stocks', 'other'];
    test('et nul for meget eller for lidt, et stort spring, og et felt, der er blevet 0', () => {
        const before = {bank: 60000, pension: 276000, debt: 40000, stocks: 290000, other: 15000};
        const after = {bank: 600000, pension: 27600, debt: 400000, stocks: 1800000, other: 0};
        assert.deepEqual(calc.suspiciousAmounts(before, after, keys), [
            {key: 'bank', from: 60000, to: 600000, kind: 'zeros', zeros: 1},
            {key: 'pension', from: 276000, to: 27600, kind: 'zeros', zeros: -1},
            {key: 'debt', from: 40000, to: 400000, kind: 'zeros', zeros: 1},
            {key: 'stocks', from: 290000, to: 1800000, kind: 'jump', factor: 1800000 / 290000},
            {key: 'other', from: 15000, to: 0, kind: 'empty'}
        ]);
    });
    test('almindelige ændringer, en ny konto, små beløb og 100 gange (to nuller) ', () => {
        const before = {bank: 60000, pension: 0, debt: 40000, stocks: 2000, other: 5000};
        const after = {bank: 75000, pension: 300000, debt: 38000, stocks: 9000, other: 0};
        assert.deepEqual(calc.suspiciousAmounts(before, after, keys), []);   // +25 %, ny konto, små beløb, 5.000 → 0 er under 10.000
        assert.equal(calc.suspiciousAmounts({bank: 6000}, {bank: 600000}, ['bank'])[0].zeros, 2);
    });
});

describe('yearColors', () => {
    const h = (date, value) => ({date, value});
    test('én firkant pr. måned: stigning og fald i fire styrker, manglende måneder og fremtiden', () => {
        const history = [h('2025-12-31', 100000), h('2026-01-31', 140000), h('2026-02-28', 130000), h('2026-03-31', 130000),
            h('2026-05-31', 150000), h('2026-06-15', 151000), h('2026-06-30', 155000)];
        const cells = calc.yearColors(history, 2026, '2026-07-10');
        assert.equal(cells.length, 12);
        const pick = m => { const c = cells[m - 1]; return [c.state, c.change, c.level, c.months]; };
        assert.deepEqual(pick(1), ['up', 40000, 4, 1]);     // årets største ændring = styrke 4
        assert.deepEqual(pick(2), ['down', -10000, 1, 1]);  // 10.000 af 40.000 = styrke 1
        assert.deepEqual(pick(3), ['flat', 0, 0, 1]);
        assert.deepEqual(pick(4), ['none', null, 0, 0]);    // ingen status i april
        assert.deepEqual(pick(5), ['up', 20000, 2, 2]);     // dækker april og maj
        assert.deepEqual(pick(6), ['up', 5000, 1, 1]);      // fra 31. maj til månedens seneste (30. juni)
        assert.deepEqual(pick(7), ['none', null, 0, 0]);    // juli er i gang, men har ingen status endnu
        assert.deepEqual(pick(8), ['future', null, 0, 0]);
    });
    test('den allerførste status har intet at sammenligne med, og et tidligere år har ingen fremtid', () => {
        const cells = calc.yearColors([h('2025-03-31', 1000), h('2025-04-30', 2000)], 2025, '2026-01-15');
        assert.equal(cells[2].state, 'first');
        assert.equal(cells[3].state, 'up');
        assert.equal(cells[11].state, 'none');
    });
});

describe('adjacentPeriod', () => {
    const options = calc.periodOptions([{date: '2025-11-30'}, {date: '2025-12-31'}, {date: '2026-01-31'}, {date: '2026-03-31'}]);
    test('næste og forrige måned med en status, på tværs af år og hen over en manglende måned', () => {
        assert.deepEqual(calc.adjacentPeriod(options, 2025, 12, 1), {year: 2026, month: 1});
        assert.deepEqual(calc.adjacentPeriod(options, 2026, 1, -1), {year: 2025, month: 12});
        assert.deepEqual(calc.adjacentPeriod(options, 2026, 1, 1), {year: 2026, month: 3});   // februar mangler
        assert.equal(calc.adjacentPeriod(options, 2026, 3, 1), null);                          // den seneste
        assert.equal(calc.adjacentPeriod(options, 2025, 11, -1), null);                        // den første
    });
    test('hele året: næste og forrige år', () => {
        assert.deepEqual(calc.adjacentPeriod(options, 2025, null, 1), {year: 2026, month: null});
        assert.deepEqual(calc.adjacentPeriod(options, 2026, null, -1), {year: 2025, month: null});
        assert.equal(calc.adjacentPeriod(options, 2026, null, 1), null);
    });
});

describe('budget: udgifter i måneden', () => {
    const expenses = [
        {id:'a1', date:'2026-12-01', cat:'catMad', amount:1120},
        {id:'a3', date:'2026-12-03', cat:'catMad', amount:245, note:'Netto'},
        {id:'a2', date:'2026-12-03', cat:'catFritid', amount:'1540'},
        {id:'a4', date:'2026-12-03', cat:'catMad', amount:85},
        {id:'b1', date:'2026-11-30', cat:'catMad', amount:999},
        {id:'c1', date:'2026-12-02', cat:'custom-gone', amount:50},
        {id:'c2', date:'2026-12-02', cat:'catToej', amount:'ikke et tal'}
    ];
    const categories = [{id:'catMad', group:'behov'}, {id:'catTransport', group:'behov'}, {id:'catFritid', group:'onsker'}, {id:'catToej', group:'onsker'}];
    const items = {catMad:[{amount:3800}], catTransport:[{amount:1500}], catFritid:[{amount:1200}], catToej:[{amount:600, freq:12}]};

    test('måneden for en dato, og en måned frem og tilbage hen over nytår', () => {
        assert.equal(calc.monthOf('2026-12-03'), '2026-12');
        assert.equal(calc.shiftMonth('2026-01', -1), '2025-12');
        assert.equal(calc.shiftMonth('2026-12', 1), '2027-01');
        assert.equal(calc.shiftMonth('2026-03', -14), '2025-01');
    });

    test('kun månedens udgifter, nyeste først, og på samme dag den senest tilføjede først', () => {
        assert.deepEqual(calc.expensesInMonth(expenses, '2026-12', 'catMad').map(e => e.id), ['a4', 'a3', 'a1']);
        assert.deepEqual(calc.expensesInMonth(expenses, '2026-11').map(e => e.id), ['b1']);
        assert.deepEqual(calc.expensesInMonth(expenses, '2027-01'), []);
    });

    test('summen pr. kategori i en måned; ugyldige beløb tæller som 0', () => {
        assert.deepEqual(calc.spentByCategory(expenses, '2026-12'), {catMad:1450, catFritid:1540, 'custom-gone':50, catToej:0});
    });

    test('under, præcis på, over og uden budget - i hele kroner', () => {
        assert.deepEqual(calc.budgetUse(3120, 3800), {spent:3120, budget:3800, left:680, share:3120 / 3800, state:'ok'});
        assert.equal(calc.budgetUse(248, 248).state, 'full');
        assert.equal(calc.budgetUse(83.2, 1000 / 12).state, 'full');     // 83 af 83 kr.
        assert.equal(calc.budgetUse(1540, 1200).state, 'over');
        assert.equal(calc.budgetUse(1540, 1200).left, -340);
        assert.equal(calc.budgetUse(450, 0).state, 'nobudget');
        assert.equal(calc.budgetUse(450, 0).share, null);
        assert.equal(calc.budgetUse(0, 0).state, 'ok');
    });

    test('månedens oversigt: kun kategorier med udgifter, i kategoriernes rækkefølge, og ukendte til sidst', () => {
        const m = calc.monthSpending({categories, items, expenses, month:'2026-12'});
        assert.deepEqual(m.rows.map(r => [r.catId, r.count, Math.round(r.spent), r.state]),
            [['catMad', 3, 1450, 'ok'], ['catFritid', 1, 1540, 'over'], ['catToej', 1, 0, 'ok'], ['custom-gone', 1, 50, 'nobudget']]);
        assert.equal(m.rows.at(-1).unknown, true);
        assert.equal(m.rows[2].budget, 50);                                // årlig post på 600 kr. = 50 kr. pr. måned
        assert.equal(m.spent, 3040);
        assert.equal(m.budget, 3800 + 1500 + 1200 + 50);
        assert.equal(m.over, 2);
        assert.equal(m.count, 6);
    });

    test('en måned uden udgifter', () => {
        const m = calc.monthSpending({categories, items, expenses, month:'2026-10'});
        assert.deepEqual([m.rows, m.spent, m.over, m.count], [[], 0, 0, 0]);
    });
});

describe('faste udgifter', () => {
    const categories = [{id:'catBolig', group:'behov'}, {id:'catTransport', group:'behov'}, {id:'catTelefoni', group:'behov'}, {id:'catFritid', group:'onsker'}];
    const fixedItems = () => ({
        catBolig: [{label:'Husleje', amount:8500, freq:1, id:'p-leje', fixed:true, fixedFrom:'2026-10'}],
        catTransport: [{label:'Rejsekort', amount:600, id:'p-kort', fixed:true, fixedFrom:'2026-12'}, {label:'Benzin', amount:900}],
        catTelefoni: [{label:'Internet', amount:299, id:'p-net', fixed:true, fixedFrom:'2026-12'}, {label:'Mobilforsikring', amount:1200, freq:12, id:'p-fors', fixed:true, fixedFrom:'2026-12'}],
        catFritid: [{label:'Fitness', amount:0, id:'p-fit', fixed:true, fixedFrom:'2026-12'}]
    });
    const sync = (items, expenses, month = '2026-12') => calc.syncFixedExpenses({items, expenses, month});

    test('en post bliver fast fra denne måned og beholder sit id, når den bliver almindelig igen', () => {
        let n = 0;
        const newId = () => 'id' + (++n);
        const on = calc.setItemFixed({label:'Husleje', amount:8500, freq:1}, true, '2026-12', newId);
        assert.deepEqual(on, {label:'Husleje', amount:8500, freq:1, id:'id1', fixed:true, fixedFrom:'2026-12'});
        assert.deepEqual(calc.setItemFixed(on, true, '2027-03', newId), on);              // allerede fast: uændret
        const off = calc.setItemFixed(on, false, '2027-03', newId);
        assert.deepEqual(off, {label:'Husleje', amount:8500, freq:1, id:'id1'});
        assert.equal(calc.setItemFixed(off, true, '2027-03', newId).fixedFrom, '2027-03');
        assert.equal(n, 1);
    });

    test('beløbet pr. måned rundes til øre', () => {
        assert.equal(calc.fixedMonthlyAmount({amount:1200, freq:12}), 100);
        assert.equal(calc.fixedMonthlyAmount({amount:1000, freq:3}), 333.33);
        assert.equal(calc.fixedMonthlyAmount({amount:'299'}), 299);
    });

    test('hver fast post får en udgift den 1. i hver måned, fra den blev fast; en post på 0 kr. tæller ikke', () => {
        const list = sync(fixedItems(), []);
        assert.deepEqual(list.map(e => [e.id, e.date, e.cat, e.amount, e.note, e.fixed]), [
            ['fast-2026-10-p-leje', '2026-10-01', 'catBolig', 8500, 'Husleje', 'p-leje'],
            ['fast-2026-11-p-leje', '2026-11-01', 'catBolig', 8500, 'Husleje', 'p-leje'],
            ['fast-2026-12-p-leje', '2026-12-01', 'catBolig', 8500, 'Husleje', 'p-leje'],
            ['fast-2026-12-p-kort', '2026-12-01', 'catTransport', 600, 'Rejsekort', 'p-kort'],
            ['fast-2026-12-p-net', '2026-12-01', 'catTelefoni', 299, 'Internet', 'p-net'],
            ['fast-2026-12-p-fors', '2026-12-01', 'catTelefoni', 100, 'Mobilforsikring', 'p-fors']
        ]);
        assert.equal(sync(fixedItems(), list), null);                                     // intet at gøre anden gang
    });

    test('gamle budgetter uden faste poster og udgifter røres ikke', () => {
        const items = {catMad:[{label:'Mad', amount:3800}], catBolig:[{label:'Leje', amount:8000, freq:1}]};
        const expenses = [{id:'a1', date:'2026-12-03', cat:'catMad', amount:245, note:'Netto'}];
        assert.equal(sync(items, expenses), null);
        assert.equal(sync({}, []), null);
        assert.equal(sync(null, []), null);
    });

    test('højst 24 måneder tilbage, hvis appen ikke har været åbnet længe', () => {
        const items = {catBolig:[{label:'Leje', amount:8000, id:'p1', fixed:true, fixedFrom:'2020-01'}]};
        const list = sync(items, []);
        assert.equal(list.length, calc.FIXED_FILL_MONTHS);
        assert.equal(list[0].date, '2025-01-01');
        assert.equal(list.at(-1).date, '2026-12-01');
    });

    test('i denne måned følger udgiften posten: nyt beløb, nyt navn', () => {
        const before = sync(fixedItems(), []);
        const items = fixedItems();
        items.catBolig[0].amount = 8900;
        items.catBolig[0].label = 'Husleje inkl. varme';
        const after = sync(items, before);
        const leje = month => after.find(e => e.id === `fast-${month}-p-leje`);
        assert.deepEqual([leje('2026-12').amount, leje('2026-12').note], [8900, 'Husleje inkl. varme']);
        assert.deepEqual([leje('2026-11').amount, leje('2026-11').note], [8500, 'Husleje']);    // tidligere måneder står fast
    });

    test('et beløb rettet i måneden og en udgift sprunget over bliver stående, når posten ændres', () => {
        const list = sync(fixedItems(), []).map(e =>
            e.id === 'fast-2026-12-p-net' ? {...e, amount:349, edited:true}
            : e.id === 'fast-2026-12-p-kort' ? {...e, skipped:true} : e);
        const items = fixedItems();
        items.catTelefoni[0].amount = 319;
        items.catTransport[0].amount = 650;
        const after = sync(items, list);
        assert.equal(after.find(e => e.id === 'fast-2026-12-p-net').amount, 349);
        assert.deepEqual(after.find(e => e.id === 'fast-2026-12-p-kort'), {...list.find(e => e.id === 'fast-2026-12-p-kort'), amount:650});
    });

    test('en slettet eller ikke længere fast post forsvinder fra denne måned - men ikke fra de tidligere', () => {
        const list = sync(fixedItems(), []);
        const items = fixedItems();
        delete items.catBolig[0].fixed;                                                     // ikke længere fast
        items.catTelefoni.splice(0, 1);                                                     // Internet slettet
        const after = sync(items, list);
        assert.deepEqual(after.filter(e => e.fixed === 'p-leje').map(e => e.date), ['2026-10-01', '2026-11-01']);
        assert.equal(after.some(e => e.fixed === 'p-net'), false);
        // En rettet udgift bliver stående, også når posten er væk.
        const edited = list.map(e => e.id === 'fast-2026-12-p-net' ? {...e, amount:349, edited:true} : e);
        assert.equal(sync(items, edited).find(e => e.id === 'fast-2026-12-p-net').amount, 349);
        // Fortryd: posten kommer tilbage, og udgiften med den - med samme id.
        assert.deepEqual(sync(fixedItems(), after).filter(e => e.date === '2026-12-01').map(e => e.id).sort(),
            list.filter(e => e.date === '2026-12-01').map(e => e.id).sort());
    });

    test('telefon og computer laver den samme udgift, så den ikke tælles dobbelt, når filerne flettes', () => {
        const phone = sync(fixedItems(), [{id:'p1', date:'2026-12-02', cat:'catFritid', amount:120}]);
        const pc = sync(fixedItems(), [{id:'c1', date:'2026-12-03', cat:'catFritid', amount:60}]);
        const keys = ['budgetExpenses'], idKeys = ['budgetExpenses'];
        const plan = calc.planSync({local:{budgetExpenses:phone}, incoming:{budgetExpenses:pc}, keys, idKeys});
        assert.deepEqual(plan[0].conflicts, []);
        const merged = calc.applySync(plan, {budgetExpenses:phone}, {budgetExpenses:pc}).changes.budgetExpenses;
        assert.equal(merged.filter(e => e.fixed).length, phone.filter(e => e.fixed).length);
    });

    test('månedens forbrug: faste udgifter tæller med og står i deres egne kategorier', () => {
        const items = fixedItems();
        const typed = [
            {id:'t1', date:'2026-12-03', cat:'catTransport', amount:420, note:'Taxa'},
            {id:'t2', date:'2026-12-04', cat:'catFritid', amount:250}
        ];
        const list = sync(items, typed).map(e => e.id === 'fast-2026-12-p-fors' ? {...e, skipped:true} : e);
        const m = calc.monthSpending({categories, items, expenses:list, month:'2026-12'});
        assert.deepEqual(m.rows.map(r => [r.catId, r.spent, r.fixed, r.count]),
            [['catBolig', 8500, 8500, 1], ['catTransport', 1020, 600, 2], ['catTelefoni', 299, 299, 1], ['catFritid', 250, 0, 1]]);
        assert.equal(m.rows[0].state, 'full');
        assert.equal(m.spent, 8500 + 600 + 299 + 420 + 250);                               // forsikringen er fjernet i december
        assert.deepEqual(m.fixed, {spent: 8500 + 600 + 299, count:3, skipped:1});
        assert.equal(m.count, 5);
        assert.equal(calc.spentByCategory(list, '2026-12').catTelefoni, 299);
    });

    test('en kategori, hvor den faste udgift kun er fjernet i måneden, beholder sin række, så den kan medregnes igen', () => {
        const items = fixedItems();
        const list = sync(items, []).map(e => e.id === 'fast-2026-12-p-leje' ? {...e, skipped:true} : e);
        const m = calc.monthSpending({categories, items, expenses:list, month:'2026-12'});
        assert.deepEqual(m.rows.find(r => r.catId === 'catBolig'), {catId:'catBolig', count:0, fixed:0, spent:0, budget:8500, left:8500, share:0, state:'ok'});
        // Stoppet fra december og frem: så er rækken væk.
        const stopped = calc.stopFixedFrom({items, expenses: sync(items, []), itemId:'p-leje', month:'2026-12'});
        const after = calc.monthSpending({categories, items: stopped.items, expenses: stopped.expenses, month:'2026-12'});
        assert.equal(after.rows.some(r => r.catId === 'catBolig'), false);
    });

    test('en kategori med kun faste udgifter kan være over budget', () => {
        const items = fixedItems();
        const list = sync(items, []).map(e => e.id === 'fast-2026-12-p-net' ? {...e, amount:400, edited:true} : e);
        const m = calc.monthSpending({categories, items, expenses:list, month:'2026-12'});
        assert.equal(m.rows.find(r => r.catId === 'catTelefoni').state, 'over');
        assert.equal(m.over, 1);
    });

    test('den kategori, der er tættest på grænsen - eller dem, der er over', () => {
        const rows = [
            {catId:'a', budget:3800, spent:1915, share:1915 / 3800, state:'ok'},
            {catId:'b', budget:500, spent:450, share:0.9, state:'ok'},
            {catId:'c', budget:0, spent:0, share:null, state:'ok'}
        ];
        assert.equal(calc.spendWatch(rows).closest.catId, 'b');
        assert.deepEqual(calc.spendWatch(rows.concat({catId:'d', budget:100, spent:150, share:1.5, state:'over'})).over.map(r => r.catId), ['d']);
        assert.equal(calc.spendWatch([]), null);
        // En kategori med kun faste udgifter (huslejen) er betalt - ikke "tættest på grænsen".
        const bolig = {catId:'bolig', budget:8500, spent:8500, fixed:8500, share:1, state:'full'};
        assert.equal(calc.spendWatch([bolig, ...rows]).closest.catId, 'b');
        assert.equal(calc.spendWatch([bolig]), null);
        assert.equal(calc.spendWatch([{...bolig, spent:9000, share:9000 / 8500, state:'over'}]).over[0].catId, 'bolig');
        assert.equal(calc.spendWatch([{catId:'t', budget:1500, spent:1020, fixed:600, share:0.68, state:'ok'}]).closest.catId, 't');
    });

    test('en post stoppet "fra nu af" tæller med til og med måneden før - og kan starte forfra', () => {
        const ended = {label:'Netflix', amount:129, id:'p-nf', fixed:true, fixedFrom:'2026-07', fixedUntil:'2026-11'};
        assert.deepEqual(['2026-06', '2026-07', '2026-11', '2026-12'].map(m => calc.fixedActiveIn(ended, m)), [false, true, true, false]);
        assert.equal(calc.fixedActiveIn({...ended, fixedUntil:undefined}, '2030-01'), true);
        assert.equal(calc.fixedActiveIn(null, '2026-12'), false);
        assert.equal(calc.fixedNow(ended, '2026-12'), false);
        assert.equal(calc.fixedNow(ended, '2026-11'), true);
        assert.equal(calc.fixedNow({fixed:true, fixedFrom:'2026-07'}, '2026-12'), true);
        // "Fast udgift" sat igen: forfra fra denne måned.
        const again = calc.setItemFixed(ended, true, '2027-02', () => 'nyt');
        assert.deepEqual(again, {label:'Netflix', amount:129, id:'p-nf', fixed:true, fixedFrom:'2027-02'});
        // Slået fra, når den allerede er stoppet: uændret, så andre enheder stadig kan fylde dens måneder ind.
        assert.deepEqual(calc.setItemFixed(ended, false, '2026-12', () => 'nyt'), ended);
    });

    test('en stoppet post får udgifter til og med sin sidste måned; i denne måned bliver kun en rettet eller fjernet stående', () => {
        const items = {catBolig:[{label:'Leje', amount:8000, id:'p1', fixed:true, fixedFrom:'2026-09', fixedUntil:'2026-11'}]};
        assert.deepEqual(sync(items, []).map(e => e.date), ['2026-09-01', '2026-10-01', '2026-11-01']);
        const dec = {id:'fast-2026-12-p1', date:'2026-12-01', cat:'catBolig', amount:8000, note:'Leje', fixed:'p1'};
        const kept = sync(items, [dec, {...dec, id:'x1', skipped:true}, {...dec, id:'x2', amount:8100, edited:true}]);
        assert.deepEqual(kept.filter(e => e.date === '2026-12-01').map(e => e.id), ['x1', 'x2']);
    });

    test('fjern fra denne og alle kommende måneder: posten stopper, tidligere måneder står, og intet kommer igen', () => {
        const items = fixedItems();
        const list = sync(items, []);
        const r = calc.stopFixedFrom({items, expenses:list, itemId:'p-leje', month:'2026-12'});
        assert.deepEqual(r.items.catBolig[0], {...items.catBolig[0], fixedUntil:'2026-11'});
        assert.deepEqual(items.catBolig[0].fixedUntil, undefined);                           // originalen er urørt
        const leje = r.expenses.filter(e => e.fixed === 'p-leje').map(e => [e.date, !!e.skipped]);
        assert.deepEqual(leje, [['2026-10-01', false], ['2026-11-01', false], ['2026-12-01', true]]);
        assert.equal(sync(r.items, r.expenses), null);                                        // syncen laver den ikke igen
        assert.equal(calc.monthSpending({categories, items:r.items, expenses:r.expenses, month:'2026-11'}).rows[0].spent, 8500);

        // Fra en tidligere måned: også de senere måneder fjernes.
        const past = calc.stopFixedFrom({items, expenses:list, itemId:'p-leje', month:'2026-11'});
        assert.equal(past.items.catBolig[0].fixedUntil, '2026-10');
        assert.deepEqual(past.expenses.filter(e => e.fixed === 'p-leje' && e.skipped).map(e => e.date), ['2026-11-01', '2026-12-01']);
        // Fra den måned, den blev fast: så er den bare ikke fast længere.
        const all = calc.stopFixedFrom({items, expenses:list, itemId:'p-net', month:'2026-12'});
        assert.deepEqual(all.items.catTelefoni[0], {label:'Internet', amount:299, id:'p-net'});
        assert.equal(calc.stopFixedFrom({items, expenses:list, itemId:'ukendt', month:'2026-12'}), null);

        // En anden enhed med den gamle udgave af december lægger den ikke bare ind igen: id'et er det samme, så det er en konflikt.
        const plan = calc.planSync({local:{budgetExpenses:r.expenses}, incoming:{budgetExpenses:list}, keys:['budgetExpenses'], idKeys:['budgetExpenses']});
        assert.deepEqual([plan[0].dates, plan[0].conflicts], [[], ['fast-2026-12-p-leje']]);
    });

    test('ret beløbet fra denne og alle kommende måneder: posten i budgettet får det nye beløb', () => {
        const items = fixedItems();
        const list = sync(items, []).map(e => e.id === 'fast-2026-12-p-leje' ? {...e, amount:9100, edited:true} : e);
        const r = calc.changeFixedFrom({items, expenses:list, itemId:'p-leje', month:'2026-11', amount:8900});
        assert.equal(r.items.catBolig[0].amount, 8900);
        assert.deepEqual(r.expenses.filter(e => e.fixed === 'p-leje').map(e => [e.date, e.amount, !!e.edited]),
            [['2026-10-01', 8500, false], ['2026-11-01', 8900, false], ['2026-12-01', 8900, false]]);
        assert.equal(sync(r.items, r.expenses), null);
        // En årlig post: beløbet pr. måned × 12.
        const yearly = calc.changeFixedFrom({items, expenses:list, itemId:'p-fors', month:'2026-12', amount:110});
        assert.equal(yearly.items.catTelefoni[1].amount, 1320);
        assert.equal(yearly.expenses.find(e => e.id === 'fast-2026-12-p-fors').amount, 110);
        // En udgift, der er fjernet i en af månederne, forbliver fjernet.
        const skipped = list.map(e => e.id === 'fast-2026-12-p-net' ? {...e, skipped:true} : e);
        assert.equal(calc.changeFixedFrom({items, expenses:skipped, itemId:'p-net', month:'2026-12', amount:349}).expenses.find(e => e.id === 'fast-2026-12-p-net').skipped, true);
        assert.equal(calc.changeFixedFrom({items, expenses:list, itemId:'ukendt', month:'2026-12', amount:1}), null);
    });

    test('snit pr. måned: hele måneder, hvor der er skrevet udgifter ind, med de faste og uden de fjernede', () => {
        const items = {catBolig:[{label:'Leje', amount:8000, id:'p1', fixed:true, fixedFrom:'2026-08'}]};
        const typed = [
            {id:'a1', date:'2026-10-05', cat:'catMad', amount:1800}, {id:'a2', date:'2026-10-20', cat:'catMad', amount:1200.5},
            {id:'a3', date:'2026-11-03', cat:'catFritid', amount:300},
            {id:'a4', date:'2026-12-02', cat:'catMad', amount:900}                              // december er ikke omme
        ];
        const list = sync(items, typed).map(e => e.id === 'fast-2026-11-p1' ? {...e, skipped:true} : e);
        const avg = catId => calc.categoryAverage({expenses:list, catId, month:'2026-12'});
        // August og september har kun huslejen: de tæller ikke. Oktober og november gør.
        assert.deepEqual(avg('catMad'), {average:1500.25, total:3000.5, months:['2026-10', '2026-11']});
        assert.deepEqual(avg('catBolig'), {average:4000, total:8000, months:['2026-10', '2026-11']});   // fjernet i november
        assert.equal(avg('catToej').average, 0);
        assert.equal(calc.categoryAverage({expenses:list, catId:'catMad', month:'2026-10'}), null);     // ingen hele måneder endnu
        // Højst de seneste 12 måneder.
        const long = Array.from({length:15}, (_, i) => ({id:'m' + i, date: calc.shiftMonth('2025-09', i) + '-10', cat:'catMad', amount:100 * (i + 1)}));
        const res = calc.categoryAverage({expenses:long, catId:'catMad', month:'2026-12'});
        assert.deepEqual([res.months.length, res.months[0], res.months.at(-1)], [12, '2025-12', '2026-11']);
    });

    test('posten bag en fast udgift', () => {
        assert.deepEqual(calc.findFixedItem(fixedItems(), 'p-net'), {item: fixedItems().catTelefoni[0], catId:'catTelefoni'});
        assert.equal(calc.findFixedItem(fixedItems(), 'ukendt'), null);
        assert.equal(calc.findFixedItem({catMad:[{id:'x', amount:5}]}, 'x'), null);         // ikke fast
    });
});

describe('budgettet huskes måned for måned', () => {
    const categories = [{id:'catBolig', group:'behov'}, {id:'catMad', group:'behov'}, {id:'custom-dyr', label:'Kæledyr', group:'onsker', color:'#B98D5E', custom:true}];
    const cats = {'custom-dyr': {label:'Kæledyr', group:'onsker', color:'#B98D5E'}};
    const items = {catBolig:[{amount:8500}], catMad:[{amount:3000}, {amount:9600, freq:12}], 'custom-dyr':[{amount:400}]};
    const snap = (i = items, c = categories) => calc.budgetSnapshot(c, i);
    const record = (history, month, i = items, extra = {}) => calc.recordBudget({history, snapshot: snap(i, extra.categories), month, now: 1000, ...extra});
    const mad = amount => ({...items, catMad:[{amount}]});
    const months = list => list.map(h => [h.date, h.budget.catMad]);

    test('budgettet pr. kategori pr. måned, med navnene på de egne kategorier', () => {
        assert.deepEqual(snap(), {budget:{catBolig:8500, catMad:3800, 'custom-dyr':400}, cats});
        assert.deepEqual(calc.budgetSnapshot([{id:'catMad'}, {id:'catToej'}], {catMad:[{amount:1000, freq:3}]}), {budget:{catMad:333.33}});
    });

    test('første gang gemmes budgettet fra den måned, det sidst blev ændret i - ellers fra nu', () => {
        assert.deepEqual(record([], '2026-12'), [{date:'2026-12-01', budget: snap().budget, cats, at:0}]);
        assert.deepEqual(months(record([], '2026-12', items, {changedAt: 77, since:'2026-10'})), [['2026-10-01', 3800]]);
        assert.equal(record([], '2026-12', items, {changedAt: 77, since:'2026-10'})[0].at, 77);
        assert.equal(record([], '2026-12', items, {changedAt: 77, since:'2027-03'})[0].date, '2026-12-01');   // uret har stået forkert
        assert.equal(record([], '2026-12', {}), null);                                                        // intet budget endnu
    });

    test('en ændring i januar rører ikke december, og flere ændringer i samme måned bliver til én', () => {
        const dec = record([], '2026-12');
        assert.equal(record(dec, '2026-12'), null);
        assert.equal(record(dec, '2027-01'), null);                          // et månedsskifte er ikke en ændring
        const jan = record(record(dec, '2027-01', mad(4000)), '2027-01', mad(4200));
        assert.deepEqual(months(jan), [['2026-12-01', 3800], ['2027-01-01', 4200]]);
        assert.equal(jan[1].at, 1000);
        assert.deepEqual(months(dec), [['2026-12-01', 3800]]);               // den oprindelige liste er uændret
        // Ændringer sidst i december tæller for december.
        assert.deepEqual(months(record(dec, '2026-12', mad(3900))), [['2026-12-01', 3900]]);
    });

    test('appen har været lukket i flere måneder: de måneder måles mod det budget, der gjaldt', () => {
        const history = record(record([], '2026-12'), '2027-05', mad(4500));
        const at = m => { const b = calc.budgetInMonth(history, m); return [b.budget.catMad, b.saved, b.from]; };
        assert.deepEqual(['2026-12', '2027-01', '2027-04', '2027-05', '2028-01'].map(at),
            [[3800, true, '2026-12'], [3800, true, '2026-12'], [3800, true, '2026-12'], [4500, true, '2027-05'], [4500, true, '2027-05']]);
    });

    test('måneder fra før budgettet blev gemt måles mod det ældste gemte - også efter en senere ændring', () => {
        const history = record(record([], '2026-12'), '2027-01', mad(4200));
        assert.deepEqual(calc.budgetInMonth(history, '2026-08'), {budget: snap().budget, saved:false, from:'2026-12'});
        assert.deepEqual(calc.budgetInMonth([], '2026-08'), {budget:{}, saved:false, from:null});
    });

    test('et nulstillet budget gælder fra den måned, det blev nulstillet i', () => {
        const history = record(record([], '2026-12'), '2027-02', {}, {categories: categories.slice(0, 2)});
        assert.deepEqual(calc.budgetInMonth(history, '2027-02').budget, {});
        assert.equal(calc.budgetInMonth(history, '2027-01').budget.catMad, 3800);
    });

    test('en slettet egen kategori har stadig sit navn og sit budget i de gamle måneder', () => {
        const left = categories.slice(0, 2);
        const without = {catBolig: items.catBolig, catMad: items.catMad};
        const history = record(record([], '2026-12'), '2027-02', without, {categories: left});
        assert.deepEqual(calc.deletedCategories(history, left), [{id:'custom-dyr', label:'Kæledyr', group:'onsker', color:'#B98D5E', deleted:true}]);
        assert.deepEqual(calc.deletedCategories(history, categories), []);
        assert.equal(calc.budgetInMonth(history, '2027-01').budget['custom-dyr'], 400);
        assert.equal(calc.budgetInMonth(history, '2027-02').budget['custom-dyr'], undefined);
        // Slettes den i samme måned, som budgettet blev gemt første gang, forsvinder navnet heller ikke.
        const same = record(record([], '2026-12'), '2026-12', without, {categories: left});
        assert.equal(same.length, 1);
        assert.equal(calc.deletedCategories(same, left)[0].label, 'Kæledyr');
        assert.equal(record(same, '2026-12', without, {categories: left}), null);
        // Et nyt navn huskes.
        const renamed = categories.map(c => c.custom ? {...c, label:'Hund'} : c);
        assert.equal(record(record([], '2026-12'), '2026-12', items, {categories: renamed})[0].cats['custom-dyr'].label, 'Hund');
    });

    test('månedens forbrug måles mod månedens eget budget, også i en slettet kategori', () => {
        const history = record(record([], '2026-12'), '2027-01', {catBolig:[{amount:8750}], catMad:[{amount:4200}]}, {categories: categories.slice(0, 2)});
        const expenses = [{id:'a', date:'2026-12-05', cat:'catMad', amount:4000}, {id:'b', date:'2026-12-09', cat:'custom-dyr', amount:320}, {id:'c', date:'2027-01-05', cat:'catMad', amount:4000}];
        const now = categories.slice(0, 2), itemsNow = {catBolig:[{amount:8750}], catMad:[{amount:4200}]};
        const spending = (month, c) => calc.monthSpending({categories: c, items: itemsNow, expenses, month, budget: calc.budgetInMonth(history, month).budget});
        const dec = spending('2026-12', now.concat(calc.deletedCategories(history, now)));
        assert.deepEqual([dec.budget, dec.spent, dec.over], [12700, 4320, 1]);
        assert.deepEqual(dec.rows.map(r => [r.catId, r.budget, r.state, r.unknown]), [['catMad', 3800, 'over', undefined], ['custom-dyr', 400, 'ok', undefined]]);
        const jan = spending('2027-01', now);
        assert.deepEqual([jan.budget, jan.rows[0].budget, jan.over], [12950, 4200, 0]);
        // Uden et gemt budget måles der mod posterne, som før.
        assert.equal(calc.monthSpending({categories: now, items: itemsNow, expenses, month:'2026-12'}).budget, 12950);
    });

    test('en fast post, der rettes fra en tidligere måned og frem, flytter også de gemte budgetter derfra', () => {
        const history = [{date:'2026-10-01', budget:{catTelefoni:448}, at:1}, {date:'2026-12-01', budget:{catTelefoni:498, catMad:3800}, at:2}];
        const expenses = [{date:'2026-10-01', fixed:'p-net', amount:299}, {date:'2026-11-01', fixed:'p-net', amount:299}, {date:'2026-12-01', fixed:'p-net', amount:349}];
        const change = p => calc.changeBudgetFrom({history, expenses, itemId:'p-net', catId:'catTelefoni', from:349, to:379, now:9, ...p});
        // Posten kostede 299 kr. i november og 349 kr. i december: begge ender på 379 kr.
        assert.deepEqual(change({month:'2026-11'}), [
            {date:'2026-10-01', budget:{catTelefoni:448}, at:1},
            {date:'2026-11-01', budget:{catTelefoni:528}, at:9},
            {date:'2026-12-01', budget:{catTelefoni:528, catMad:3800}, at:9}]);
        assert.deepEqual(change({month:'2026-12'}).map(h => h.budget.catTelefoni), [448, 528]);
        // Før det første gemte budget laves der ikke et nyt.
        assert.deepEqual(change({month:'2026-08'}).map(h => [h.date, h.budget.catTelefoni]), [['2026-10-01', 528], ['2026-12-01', 528]]);
        assert.deepEqual(change({month:'2026-12', history:[]}), []);
        // En udgift, der var rettet i måneden, siger ikke noget om budgettet: så bruges postens gamle beløb.
        assert.equal(change({month:'2026-12', expenses:[{date:'2026-12-01', fixed:'p-net', amount:900, edited:true}]})[1].budget.catTelefoni, 528);
    });

    describe('forbruget måned for måned', () => {
        const history = [{date:'2026-12-01', budget:{catBolig:8500, catMad:3800}, at:1}, {date:'2027-01-01', budget:{catBolig:8500, catMad:4200}, at:2}];
        const fixed = ['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02'].map(m => ({date: m + '-01', cat:'catBolig', amount:8500, fixed:'p1'}));
        const typed = [['2026-10-05', 3900], ['2026-12-05', 4000], ['2027-01-05', 4000], ['2027-02-02', 700]].map(([date, amount]) => ({date, cat:'catMad', amount}));
        const expenses = fixed.concat(typed);

        test('hver måned mod sit eget budget, fra den første måned man skrev noget ind, og den nuværende for sig', () => {
            const all = calc.spendingByMonth({expenses, history, month:'2027-02'});
            assert.deepEqual(all.map(m => [m.month, m.spent, m.budget, m.state, m.saved, m.current]), [
                ['2026-10', 12400, 12300, 'over', false, false],
                ['2026-11', 8500, 12300, 'ok', false, false],
                ['2026-12', 12500, 12300, 'over', true, false],
                ['2027-01', 12500, 12700, 'ok', true, false],
                ['2027-02', 9200, 12700, 'ok', true, true]]);
            assert.equal(all[0].fixed, 8500);
            // November har kun huslejen: den tæller ikke med i snittet, og det gør februar heller ikke.
            const s = calc.monthsSummary(all);
            assert.deepEqual([Math.round(s.average), s.count, s.over, s.budgeted, s.skipped], [12467, 3, 2, 3, 1]);
        });

        test('én kategori over tid, og snittet er det samme som kategoriens', () => {
            const food = calc.spendingByMonth({expenses, history, month:'2027-02', catId:'catMad'});
            assert.deepEqual(food.map(m => [m.spent, m.budget]), [[3900, 3800], [0, 3800], [4000, 3800], [4000, 4200], [700, 4200]]);
            assert.equal(calc.monthsSummary(food).average, calc.categoryAverage({expenses, catId:'catMad', month:'2027-02'}).average);
            assert.equal(calc.spendingByMonth({expenses, history, month:'2027-02', catId:'catFerie'})[0].state, 'ok');
        });

        test('højst 12 hele måneder plus den, der er i gang; hele sidste år kan ses i januar', () => {
            const long = Array.from({length:30}, (_, i) => ({date: calc.shiftMonth('2025-08', i) + '-10', cat:'catMad', amount:100}));
            const list = calc.spendingByMonth({expenses: long, history, month:'2028-01'});
            assert.deepEqual([list.length, list[0].month, list.at(-1).month], [13, '2027-01', '2028-01']);
            assert.equal(calc.monthsSummary(list).count, 12);
        });

        test('uden udgifter er der intet at vise, og uden hele måneder intet snit', () => {
            assert.deepEqual(calc.spendingByMonth({expenses: fixed, history, month:'2027-02'}), []);
            const only = calc.spendingByMonth({expenses:[{date:'2026-12-04', cat:'catMad', amount:50}], history, month:'2026-12'});
            assert.equal(only.length, 1);
            assert.equal(calc.monthsSummary(only), null);
        });

        test('en fjernet fast udgift tæller ikke med', () => {
            const skipped = expenses.map(e => e.date === '2026-12-01' ? {...e, skipped:true} : e);
            assert.equal(calc.spendingByMonth({expenses: skipped, history, month:'2027-02'})[2].spent, 4000);
        });
    });
});

describe('synkronisering: de gemte budgetter flettes måned for måned', () => {
    const opts = {keys:['budgetHistory'], historyKeys:['budgetHistory'], newestKeys:['budgetHistory']};
    const h = (month, mad, at) => ({date: month + '-01', budget:{catMad:mad}, at});
    const merge = (local, incoming) => {
        const data = [{budgetHistory: local}, {budgetHistory: incoming}];
        const plan = calc.planSync({local: data[0], incoming: data[1], ...opts});
        return {plan: plan[0], merged: calc.applySync(plan, ...data).changes.budgetHistory};
    };

    test('ændringer fra begge enheder beholdes, og for samme måned gælder den seneste', () => {
        const {plan, merged} = merge([h('2026-12', 3800, 10), h('2027-02', 4500, 40)], [h('2026-12', 3900, 20), h('2027-01', 4200, 30), h('2027-02', 4400, 35)]);
        assert.deepEqual(plan, {key:'budgetHistory', kind:'history', newer:null, newest:true, dates:['2026-12-01', '2027-01-01'], conflicts:[]});
        assert.deepEqual(merged, [h('2026-12', 3900, 20), h('2027-01', 4200, 30), h('2027-02', 4500, 40)]);
    });

    test('er alt i filen ældre, er der intet at hente', () => {
        const {plan, merged} = merge([h('2026-12', 3800, 10), h('2027-01', 4200, 30)], [h('2026-12', 3700, 5)]);
        assert.equal(plan.kind, 'same');
        assert.equal(merged, undefined);
    });

    test('en gammel backupfil uden gemte budgetter ændrer dem ikke', () => {
        const plan = calc.planSync({local:{budgetHistory:[h('2026-12', 3800, 10)]}, incoming:{}, ...opts});
        assert.equal(plan[0].kind, 'onlyLocal');
        assert.deepEqual(calc.applySync(plan, {}, {}).changes, {});
    });

    test('en enhed, der ikke har været brugt længe, ændrer ikke de måneder, der er kommet til imens', () => {
        // Computerens budget er sidst ændret i oktober og gemmes derfra; telefonen ændrede det i december.
        const items = {catMad:[{amount:3500}]}, categories = [{id:'catMad'}];
        const pc = calc.recordBudget({history:[], snapshot: calc.budgetSnapshot(categories, items), month:'2027-02', now:99, changedAt:5, since:'2026-10'});
        const {merged} = merge(pc, [h('2026-12', 3800, 10)]);
        assert.equal(calc.budgetInMonth(merged, '2027-02').budget.catMad, 3800);
        assert.equal(calc.budgetInMonth(merged, '2026-11').budget.catMad, 3500);
    });
});

test('kategorinavne sammenlignes uden forskel på &, og, / og store bogstaver', () => {
    assert.equal(calc.categoryNameKey('Studie/skole'), calc.categoryNameKey('Studie & skole'));
    assert.equal(calc.categoryNameKey('studie og  skole'), 'studie skole');
    assert.notEqual(calc.categoryNameKey('Studie'), calc.categoryNameKey('Studie & skole'));
    assert.equal(calc.categoryNameKey('Dagbog'), 'dagbog');
});

describe('synkronisering: udgifter flettes på id', () => {
    const keys = ['budgetExpenses'], idKeys = ['budgetExpenses'];
    const mad = {id:'a1', date:'2026-12-01', cat:'catMad', amount:245};
    const phone = {id:'p1', date:'2026-12-02', cat:'catFritid', amount:120};
    const pc = {id:'c1', date:'2026-12-01', cat:'catTransport', amount:60};
    const local = {budgetExpenses:[mad, phone]};
    const incoming = {budgetExpenses:[{...mad, amount:255}, pc]};

    test('planen viser nye udgifter og udgifter, der er rettet forskelligt', () => {
        const [item] = calc.planSync({local, incoming, keys, idKeys});
        assert.deepEqual(item, {key:'budgetExpenses', kind:'history', newer:null, by:'id', dates:['c1'], conflicts:['a1']});
    });

    test('begge enheders udgifter beholdes, sorteret efter dato, og valget afgør de rettede', () => {
        const plan = calc.planSync({local, incoming, keys, idKeys});
        const mine = calc.applySync(plan, local, incoming, {budgetExpenses:'local'}).changes.budgetExpenses;
        assert.deepEqual(mine.map(e => [e.id, e.amount]), [['a1', 245], ['c1', 60], ['p1', 120]]);
        const theirs = calc.applySync(plan, local, incoming, {budgetExpenses:'incoming'}).changes.budgetExpenses;
        assert.equal(theirs.find(e => e.id === 'a1').amount, 255);
    });

    test('en fil dækker enhedens udgifter, når hver udgift findes uændret i den', () => {
        const times = {budgetExpenses:1};
        assert.equal(fileCoversLocalData({result:local, incoming:{budgetExpenses:[pc, mad, phone]}, localTimes:times, keys, idKeys}), true);
        assert.equal(fileCoversLocalData({result:local, incoming, localTimes:times, keys, idKeys}), false);
    });
});

describe('kalenderpåmindelser i Næste skridt', () => {
    const ids = (today, extra = {}) => calc.calendarReminders({today, taxYear: Number(today.slice(0, 4)), engaged: true, ...extra}).map(r => r.id);

    test('december: realisering og pension kun med aktier/pension, forskudsopgørelsen for alle i gang', () => {
        assert.deepEqual(ids('2026-12-05', {stocks: true, pension: true}), ['realize', 'pension', 'preliminary']);
        assert.deepEqual(ids('2026-12-05'), ['preliminary']);
        assert.deepEqual(ids('2026-12-31', {stocks: true}), ['realize', 'preliminary']);
        // Ingen plads tilbage ifølge Skattegrænse: intet om realisering. Ukendt plads (null) viser den.
        assert.deepEqual(ids('2026-12-05', {stocks: true, taxRoom: 0}), ['preliminary']);
        assert.deepEqual(ids('2026-12-05', {stocks: true, taxRoom: 23400}), ['realize', 'preliminary']);
        // Satserne er ikke årets (fx 2026-tal i december 2027): ingen realisering med forkert grænse.
        assert.deepEqual(calc.calendarReminders({today: '2027-12-05', taxYear: 2026, stocks: true, engaged: true}).map(r => r.id), ['preliminary']);
    });

    test('forskudsopgørelsen vises fra den åbner (24. nov. 2026) til nytår, og kun når man er i gang', () => {
        assert.deepEqual(ids('2026-11-23'), []);
        const [prelim] = calc.calendarReminders({today: '2026-11-24', taxYear: 2026, engaged: true});
        assert.equal(prelim.id, 'preliminary');
        assert.equal(prelim.forYear, 2027);
        assert.deepEqual(calc.calendarReminders({today: '2026-11-30', taxYear: 2026}), []);
        assert.deepEqual(ids('2027-01-02'), []);
    });

    test('januar: nye grænser, når satserne er for det nye år og man har aktier eller pension', () => {
        assert.deepEqual(ids('2027-01-06', {stocks: true}), ['newRules']);
        assert.deepEqual(ids('2027-01-31', {pension: true}), ['newRules']);
        assert.deepEqual(ids('2027-02-01', {stocks: true}), []);
        assert.deepEqual(ids('2027-01-06'), []);
        assert.deepEqual(calc.calendarReminders({today: '2027-01-06', taxYear: 2026, stocks: true}).map(r => r.id), []);
    });

    test('årsopgørelsen: klar fra marts, så fristen de sidste to uger', () => {
        // 2027 står ikke i TAX_DATES: de sædvanlige datoer (25. marts, 1. maj).
        assert.deepEqual(ids('2027-03-24'), []);
        const [annual] = calc.calendarReminders({today: '2027-03-25', taxYear: 2027, engaged: true});
        assert.deepEqual(annual, {id: 'annual', key: 'cal:annual:2027', year: 2027, forYear: 2026, deadline: '2027-05-01'});
        assert.deepEqual(ids('2027-04-16'), ['annual']);
        const [deadline] = calc.calendarReminders({today: '2027-04-20', taxYear: 2027, engaged: true});
        assert.equal(deadline.id, 'annualDeadline');
        assert.equal(deadline.daysLeft, 11);
        assert.deepEqual(ids('2027-05-01'), ['annualDeadline']);
        assert.deepEqual(ids('2027-05-02'), []);
        assert.deepEqual(calc.calendarReminders({today: '2027-03-30', taxYear: 2027}), []);
    });

    test('et år i TAX_DATES bruger Skattestyrelsens egne datoer (2026: 23. marts og 20. maj)', () => {
        assert.deepEqual(calc.taxDates(2026), {annualReady: '2026-03-23', annualDeadline: '2026-05-20', preliminaryReady: '2026-11-24'});
        assert.deepEqual(ids('2026-03-22'), []);
        assert.deepEqual(ids('2026-03-23'), ['annual']);
        assert.deepEqual(ids('2026-05-06'), ['annualDeadline']);
        assert.deepEqual(ids('2026-05-20'), ['annualDeadline']);
    });

    test('nøglen indeholder året, så × kun skjuler påmindelsen i år', () => {
        const key = today => calc.calendarReminders({today, taxYear: Number(today.slice(0, 4)), stocks: true})[0].key;
        assert.equal(key('2026-12-05'), 'cal:realize:2026');
        assert.equal(key('2027-12-05'), 'cal:realize:2027');
    });

    test('ingen påmindelser midt på året', () => {
        for(const today of ['2026-06-15', '2026-08-01', '2026-10-15', '2027-02-15', '2027-07-01']){
            assert.deepEqual(ids(today, {stocks: true, pension: true}), [], today);
        }
    });
});
