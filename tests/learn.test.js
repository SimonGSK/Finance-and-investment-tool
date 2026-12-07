// Lær: værdimodellen, nøgletallene og spørgsmålene til "Test dig selv".
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { gordonValue, impliedGrowth, valuationModel, priceRatios, quizScore, savingsPath, compareFundCosts } = require('../js/calc.js');
const { LEARN_QUIZ } = require('../js/learn-quiz.js');

const near = (actual, expected, eps = 1e-9) => assert.ok(Math.abs(actual - expected) < eps, `${actual} ≠ ${expected}`);

describe('Gordons vækstmodel (Eksempel A/S: frie pengestrømme 140 mio., 100 mio. aktier, kurs 28 kr.)', () => {
    test('8 % krævet afkast og 3 % vækst giver 2.884 mio. kr. – 28,84 kr. pr. aktie, som på siden', () => {
        near(gordonValue(140, 0.08, 0.03), 2884, 1e-6);
        const r = valuationModel({price: 28, cashFlow: 140, shares: 100, requiredReturn: 0.08, growth: 0.03});
        near(r.nextCashFlow, 144.2, 1e-9);
        near(r.perShare, 28.84, 1e-9);
        near(r.vsPrice, 28.84 / 28 - 1);
    });

    test('tabellen med andre antagelser på siden passer (afrundet til hele kroner)', () => {
        const table = {0.07: [29, 36, 49], 0.08: [24, 29, 36], 0.09: [20, 24, 29]};
        for(const [r, row] of Object.entries(table)){
            [0.02, 0.03, 0.04].forEach((g, i) => assert.equal(Math.round(gordonValue(140, Number(r), g) / 100), row[i], `r=${r} g=${g}`));
        }
    });

    test('ingen værdi, når væksten ikke er lavere end det krævede afkast', () => {
        assert.equal(gordonValue(140, 0.04, 0.04), null);
        assert.equal(gordonValue(140, 0.03, 0.05), null);
    });

    test('0 % vækst er en evig pengestrøm: pengestrøm ÷ krævet afkast', () => {
        near(gordonValue(140, 0.07, 0), 2000, 1e-9);
    });

    test('regn baglæns: kursen på 28 kr. svarer til ca. 2,9 % vækst ved 8 % krævet afkast', () => {
        const g = impliedGrowth(2800, 140, 0.08);
        near(g, 84 / 2940);
        // ... og den vækst giver præcis kursen igen
        near(gordonValue(140, 0.08, g), 2800, 1e-6);
        near(valuationModel({price: 28, cashFlow: 140, shares: 100, requiredReturn: 0.08, growth: 0.03}).impliedGrowth, g);
    });

    test('en høj pris i forhold til pengestrømmen kræver høj vækst, en lav pris svarer til skrumpende pengestrømme', () => {
        assert.ok(impliedGrowth(5000, 140, 0.08) > 0.05);
        assert.ok(impliedGrowth(1000, 140, 0.08) < 0);
        // ... men aldrig så høj som det krævede afkast
        assert.ok(impliedGrowth(1e9, 140, 0.08) < 0.08);
        assert.equal(impliedGrowth(2800, 0, 0.08), null);
        assert.equal(impliedGrowth(0, 140, 0.08), null);
    });

    test('dit eget selskab: tal, der mangler eller ikke giver mening, giver en forklaring i stedet for et tal', () => {
        const base = {price: 150, cashFlow: 900, shares: 120, requiredReturn: 0.08, growth: 0.025};
        near(valuationModel(base).perShare, 900 * 1.025 / 0.055 / 120);
        assert.deepEqual(valuationModel({...base, price: null}), {error: 'missing'});
        assert.deepEqual(valuationModel({...base, cashFlow: -50}), {error: 'cashFlow'});
        assert.deepEqual(valuationModel({...base, shares: 0}), {error: 'shares'});
        assert.deepEqual(valuationModel({...base, price: 0}), {error: 'price'});
        assert.deepEqual(valuationModel({...base, growth: 0.08}), {error: 'growth'});
    });
});

describe('P/E og direkte afkast', () => {
    test('Eksempel A/S: kurs 28, EPS 1,40, udbytte 0,70', () => {
        const r = priceRatios(28, 1.4, 0.7);
        near(r.pe, 20);
        near(r.earningsYield, 0.05);
        near(r.dividendYield, 0.025);
        near(r.payout, 0.5);
    });

    test('P/E og udbyttegrad giver ingen mening ved underskud; indtjeningsafkastet bliver negativt', () => {
        const r = priceRatios(50, -2, 1);
        assert.equal(r.pe, null);
        assert.equal(r.payout, null);
        near(r.earningsYield, -0.04);
        near(r.dividendYield, 0.02);
    });

    test('intet udbytte (tomt felt) er 0 %, og uden kurs regnes intet', () => {
        assert.deepEqual(priceRatios(100, 5, null), {pe: 20, earningsYield: 0.05, dividendYield: 0, payout: 0});
        assert.deepEqual(priceRatios(null, 5, 1), {pe: null, earningsYield: null, dividendYield: null, payout: 0.2});
    });
});

describe('Hvad koster ÅOP over mange år?', () => {
    const defaults = {monthly: 3000, years: 30, grossReturn: 0.07, aopA: 0.002, aopB: 0.015};

    test('3.000 kr. om måneden i 30 år med 7 %: ÅOP 0,2 % mod 1,5 % giver ca. 3,38 mod 2,67 mio. kr. – 709.000 kr. eller 21 %', () => {
        const r = compareFundCosts(defaults);
        assert.equal(r.deposited, 1080000);
        assert.equal(r.cheaper, 'a');
        near(r.a.netReturn, 0.068);
        near(r.b.netReturn, 0.055);
        assert.equal(Math.round(r.a.end / 1e4) / 100, 3.38);
        assert.equal(Math.round(r.b.end / 1e4) / 100, 2.67);
        assert.equal(Math.round(r.difference / 1000) * 1000, 709000);
        assert.equal(Math.round(r.share * 100), 21);
        near(r.difference, r.a.end - r.b.end);
        near(r.share, r.difference / r.a.end);
    });

    test('opsparingen: indskud sidst i hver måned, månedsrente så tolv måneder giver årets afkast', () => {
        // Uden afkast er det bare indskuddene.
        assert.deepEqual(savingsPath(1000, 2, 0), [0, 12000, 24000]);
        // Ét år med 12 %: hvert indskud forrentes i de måneder, der er tilbage af året.
        const f = Math.pow(1.12, 1 / 12);
        const expected = Array.from({length: 12}, (_, k) => 1000 * Math.pow(f, 11 - k)).reduce((s, v) => s + v, 0);
        near(savingsPath(1000, 1, 0.12)[1], expected, 1e-6);
        // Et indskud, der står et helt år, vokser med præcis årets afkast.
        const two = savingsPath(1000, 2, 0.12);
        near(two[2] - savingsPath(1000, 1, 0.12)[1] * 1.12, expected, 1e-6);
        assert.equal(savingsPath(3000, 30, 0.068).length, 31);
    });

    test('det er ligegyldigt, om den billigste fond står som A eller B', () => {
        const r = compareFundCosts({...defaults, aopA: 0.015, aopB: 0.002});
        const forward = compareFundCosts(defaults);
        assert.equal(r.cheaper, 'b');
        near(r.difference, forward.difference);
        near(r.share, forward.share);
    });

    test('samme ÅOP giver ingen forskel', () => {
        const r = compareFundCosts({...defaults, aopB: 0.002});
        assert.equal(r.cheaper, null);
        assert.equal(r.difference, 0);
        assert.equal(r.share, 0);
    });

    test('forskellen vokser med årene, og en ÅOP over afkastet giver negativt afkast', () => {
        const short = compareFundCosts({...defaults, years: 10});
        assert.ok(short.share < compareFundCosts(defaults).share);
        assert.ok(short.difference < compareFundCosts(defaults).difference);
        const r = compareFundCosts({...defaults, grossReturn: 0.02, aopB: 0.03});
        near(r.b.netReturn, -0.01);
        assert.ok(r.b.end < r.deposited);
    });

    test('tomme eller umulige tal giver en fejl i stedet for et tal', () => {
        assert.deepEqual(compareFundCosts({...defaults, monthly: null}), {error: 'missing'});
        assert.deepEqual(compareFundCosts({...defaults, aopB: NaN}), {error: 'missing'});
        assert.deepEqual(compareFundCosts({...defaults, monthly: 0}), {error: 'monthly'});
        assert.deepEqual(compareFundCosts({...defaults, aopA: -0.001}), {error: 'aop'});
        assert.deepEqual(compareFundCosts({...defaults, aopB: 0.11}), {error: 'aop'});
        assert.deepEqual(compareFundCosts({...defaults, years: 0}), {error: 'years'});
    });
});

describe('Test dig selv', () => {
    test('point tælles, og testen er færdig, når alle er besvaret', () => {
        assert.deepEqual(quizScore([1, 2, null], [1, 0, 3]), {answered: 2, right: 1, total: 3, done: false});
        assert.deepEqual(quizScore([1, 0, 3], [1, 0, 3]), {answered: 3, right: 3, total: 3, done: true});
        assert.deepEqual(quizScore([], [1, 0]), {answered: 0, right: 0, total: 2, done: false});
    });

    for(const page of ['1', '2', '3']){
        test(`side ${page}: 4–6 spørgsmål med fire forskellige svar, ét rigtigt, en forklaring og et afsnit at læse`, () => {
            const qs = LEARN_QUIZ[page];
            assert.ok(qs.length >= 4 && qs.length <= 6);
            qs.forEach((q, i) => {
                assert.equal(q.options.length, 4, `spørgsmål ${i + 1}`);
                assert.equal(new Set(q.options).size, 4, `spørgsmål ${i + 1} har ens svar`);
                assert.ok(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < 4, `spørgsmål ${i + 1}`);
                for(const key of ['q', 'why', 'see', 'short']) assert.ok(q[key]?.trim(), `spørgsmål ${i + 1} mangler ${key}`);
            });
            // Det rigtige svar står ikke altid samme sted.
            assert.ok(new Set(qs.map(q => q.answer)).size >= 3);
        });
    }

    test('satser i teksten er navne, siden kender', () => {
        const known = ['ASK_TAX', 'AKT_TAX_LOW', 'AKT_TAX_HIGH', 'PAL_SKAT'];
        const text = JSON.stringify(LEARN_QUIZ);
        for(const [, name] of text.matchAll(/\{([A-Z_0-9]+)\}/g)) assert.ok(known.includes(name), name);
    });
});
