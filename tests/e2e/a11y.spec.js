// Tilgængelighed: axe-core (samme motor som Lighthouse og browsernes udviklerværktøjer)
// tjekker hver side og dialog for WCAG 2.1 A og AA - fx kontrast, navne på knapper og felter,
// og at alt kan nås med tastaturet. Begge temaer, og telefonens bundmenu og ark.
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

// Uden animationer (som "Reducer bevægelse"): ellers kan axe måle et ark eller en dialog,
// mens den toner frem, og se for svag kontrast. Hver test gennemgår mange sider og dialoger,
// så de får mere tid end standarden på 30 sekunder.
test.use({ reducedMotion: 'reduce' });
test.setTimeout(90000);

const VIEWS = [['overview'], ['tools', 'showTool', 1], ['tools', 'showTool', 2], ['tools', 'showTool', 3], ['tools', 'showTool', 5],
    ['tools', 'showTool', 7], ['learn', 'showLearnTool', 1], ['learn', 'showLearnTool', 2], ['learn', 'showLearnTool', 3], ['housing', 'showHousingTool', 1], ['housing', 'showHousingTool', 2],
    ['housing', 'showHousingTool', 3], ['budget'], ['formue'], ['month'], ['portfolio']];

/** Kører axe og giver en kort, læsbar liste over fejl (tom, når alt er i orden). */
async function violations(page, where){
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    return result.violations.flatMap(v => v.nodes.map(n => `${where}: ${v.id} – ${n.target.join(' ')} – ${(n.any[0] || n.all[0] || n.none[0])?.message || v.help}`));
}

/** Et par måneder med tal, så tabeller, grafer og kort har indhold at tjekke. */
async function withData(page, theme){
    await page.goto('/index.html');
    await page.evaluate(theme => {
        const nw = (date, value) => ({date, value, liquid: value * 0.6, netCatKontanter: value * 0.3, netCatAktier: value * 0.3, netCatPension: value * 0.4, netCatFrivaerdi: 0, netCatAndet: 0, debt: 20000});
        localStorage.setItem('netWorthHistory', JSON.stringify([nw('2026-06-30', 480000), nw('2026-07-31', 500000), nw('2026-08-31', 520000)]));
        localStorage.setItem('portfolioHistory', JSON.stringify([{date: '2026-07-31', value: 300000, deposit: 250000, dividend: 0}, {date: '2026-08-31', value: 310000, deposit: 255000, dividend: 500}]));
        localStorage.setItem('budgetItems', JSON.stringify({catBolig: [{label: 'Husleje', amount: 10000}], catOpsparing: [{label: 'Aktier', amount: 3000}]}));
        // Udgifter i tre måneder, så Budget har Måned for måned med: én måned over budget og den, der er i gang.
        const month = shiftMonth(monthOf(todayIso()), -2);
        localStorage.setItem('budgetExpenses', JSON.stringify([[month, 14000], [shiftMonth(month, 1), 9000], [shiftMonth(month, 2), 500]]
            .map(([m, amount], i) => ({id: 'u' + i, date: m + '-01', cat: 'catBolig', amount, note: 'Husleje'}))));
        localStorage.setItem('theme', theme);
        localStorage.setItem('hasSeenIntroBanner', 'true');
    }, theme);
    await page.reload();
}

for(const theme of ['dark', 'light']){
    test(`tilgængelighed (${theme === 'dark' ? 'mørkt' : 'lyst'} tema): alle sider og dialoger`, async ({ page }) => {
        await withData(page, theme);
        const found = [];
        for(const [section, fn, n] of VIEWS){
            await page.evaluate(([s, f, n]) => { showSection(s); if(f) window[f](n); }, [section, fn, n]);
            await page.waitForTimeout(100);
            found.push(...await violations(page, section + (n || '')));
        }
        // Lær: de nye sider med alle afsnit foldet ud, så figurerne og eksempelkortet også bliver tjekket.
        for(const n of [2, 3]){
            await page.evaluate(n => { showLearnTool(n); document.querySelectorAll(`#learn${n} details`).forEach(d => { d.open = true; }); }, n);
            await page.waitForTimeout(100);
            found.push(...await violations(page, `learn${n} foldet ud`));
        }
        // Dialogerne: indstillinger, månedsstatus, hjælp, feedback og genveje.
        for(const [name, open] of [['indstillinger', () => toggleSettings(true)], ['månedsstatus', () => openMonthlyStatus()],
            ['hjælp', () => openHelp()], ['feedback', () => openFeedbackDialog()], ['genveje', () => openShortcutsDialog()],
            ['kategori måned for måned', () => openCategoryMonthDialog('catBolig', shiftMonth(monthOf(todayIso()), -2))],
            ['tastefejl', () => { warnSuspiciousAmounts([{key: 'pension', from: 276000, to: 2760000, kind: 'zeros', zeros: 1}]); }],
            ['tilpas oversigt', () => { openOverviewCardsDialog(); document.querySelector('.card-slot-btn').click(); }]]){
            await page.evaluate(open);
            await page.waitForTimeout(150);
            found.push(...await violations(page, name));
            await page.keyboard.press('Escape');
        }
        await page.goto('/privatliv.html');
        found.push(...await violations(page, 'privatliv'));
        expect(found).toEqual([]);
    });
}

test('tilgængelighed på telefon: bundmenuen og arkene @mobil', async ({ page }) => {
    await withData(page, 'dark');
    const phone = await page.evaluate(() => window.innerWidth <= 640);
    test.skip(!phone, 'bundmenuen findes kun på telefoner');
    const found = await violations(page, 'oversigt');
    for(const kind of ['trackers', 'tools', 'more']){
        await page.evaluate(k => openNavSheet(k), kind);
        await page.waitForTimeout(250);
        found.push(...await violations(page, 'ark ' + kind));
        await page.keyboard.press('Escape');
    }
    // Den guidede månedsstatus: datoen og et felt.
    await page.evaluate(() => openMonthlyStatus());
    found.push(...await violations(page, 'guidet status: dato'));
    await page.locator('.guided .btn-primary').click();
    found.push(...await violations(page, 'guidet status: felt'));
    await page.keyboard.press('Escape');
    expect(found).toEqual([]);
});
