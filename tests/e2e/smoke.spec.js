// Røgtest af hele siden i en rigtig browser. Hver test svarer til en slags
// fejl, der faktisk er sket: JavaScript-fejl ved indlæsning, grafer der ikke
// passer til deres boks, vandret scroll på mobil, og data der blev overskrevet
// uden advarsel.
const { test, expect } = require('@playwright/test');

// Alle steder på siden, der kan vises: [sektion, funktion der viser værktøjet, nummer]
const VIEWS = [
    ['tools', 'showTool', 1], ['tools', 'showTool', 2], ['tools', 'showTool', 3],
    ['portfolio', null, null], ['tools', 'showTool', 5], ['tools', 'showTool', 7],
    ['learn', 'showLearnTool', 1], ['learn', 'showLearnTool', 2], ['learn', 'showLearnTool', 3],
    ['housing', 'showHousingTool', 1], ['housing', 'showHousingTool', 2], ['housing', 'showHousingTool', 3],
    ['budget', null, null], ['formue', null, null], ['month', null, null], ['overview', null, null]
];

async function openView(page, [section, fn, n]){
    await page.evaluate(([section, fn, n]) => {
        showSection(section);
        if(fn) window[fn](n);
    }, [section, fn, n]);
    await page.waitForTimeout(150);
}

/** Samler JavaScript-fejl; eksterne skrifttyper, der ikke kan hentes, ignoreres. */
/** Åbner indstillingerne med en gruppe foldet ud (grupperne er foldet sammen fra start). */
async function openSettings(page, group){
    await page.locator('#settingsBtn').click();
    await page.getByRole('dialog', { name: 'Indstillinger' }).locator('summary', { hasText: group }).click();
}

function collectErrors(page){
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', msg => {
        if(msg.type() === 'error' && !/fonts\.(googleapis|gstatic)/.test(msg.location().url || '')) errors.push(msg.text());
    });
    return errors;
}

test('siden indlæses uden fejl, og alle værktøjer kan vises', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/index.html');
    for(const view of VIEWS) await openView(page, view);
    expect(errors).toEqual([]);
});

test('hver synlig graf fylder præcis sin boks', async ({ page }) => {
    await page.goto('/index.html');
    // Porteføljetrackeren og formuehistorikken skal have data, før deres grafer tegnes.
    await page.evaluate(() => {
        const pts = [['2026-06-30', 180000, 20000, 5000], ['2026-07-31', 192000, 18000, 3000], ['2026-08-31', 205000, 15000, 3000]];
        localStorage.setItem('portfolioHistory', JSON.stringify(pts.map(([date, stockValue, cash, deposit]) =>
            ({date, portfolioValue: stockValue + cash, stockValue, cash, traded: deposit, deposit, dividend: 0}))));
        localStorage.setItem('netWorthHistory', JSON.stringify([
            {date: '2026-07-31', value: 500000, liquid: 300000, netCatKontanter: 100000, netCatAktier: 200000, netCatPension: 200000, netCatFrivaerdi: 0, netCatAndet: 0, debt: 0},
            {date: '2026-08-31', value: 520000, liquid: 320000, netCatKontanter: 110000, netCatAktier: 210000, netCatPension: 200000, netCatFrivaerdi: 0, netCatAndet: 0, debt: 0}
        ]));
    });
    await page.reload();
    for(const view of VIEWS){
        await openView(page, view);
        const mismatches = await page.evaluate(() => [...document.querySelectorAll('canvas')]
            .filter(c => c.offsetParent !== null)
            .map(c => {
                const chart = Chart.getChart(c);
                const box = c.parentElement.getBoundingClientRect();
                return {id: c.id, chartW: chart.width, chartH: chart.height, boxW: Math.round(box.width), boxH: Math.round(box.height)};
            })
            .filter(m => Math.abs(m.chartW - m.boxW) > 2 || Math.abs(m.chartH - m.boxH) > 2));
        expect(mismatches, `${view.join('/')}`).toEqual([]);
    }
});

test('ingen vandret scroll, ingen zoom-felter og foldede forklaringer på små skærme @mobil', async ({ page }) => {
    await page.goto('/index.html');
    const width = await page.evaluate(() => window.innerWidth);
    const phone = width <= 640;
    for(const view of VIEWS){
        await openView(page, view);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, `${view.join('/')} ved ${width}px`).toBeLessThanOrEqual(1);
        // Indhold, der stikker ud over sit panel, bliver skåret af - også uden vandret scroll på siden.
        const clipped = await page.evaluate(() => [...document.querySelectorAll('.panel .data-table-wrap, .panel .field, .panel .chart-wrap, .panel .stat')]
            .filter(e => e.offsetParent)
            .filter(e => e.getBoundingClientRect().right > e.closest('.panel').getBoundingClientRect().right + 1)
            .map(e => (e.closest('[id]')?.id || '') + ' ' + e.className));
        expect(clipped, `${view.join('/')} ved ${width}px`).toEqual([]);
    }
    // iPhone zoomer ind i felter med tekst under 16 px - og zoomer ikke ud igen.
    if(phone){
        const small = await page.evaluate(() => [...document.querySelectorAll('input, select, textarea')]
            .filter(i => i.offsetParent && parseFloat(getComputedStyle(i).fontSize) < 16).map(i => i.id || i.name || i.type));
        expect(small).toEqual([]);
    }
    // Lange forklaringer er foldet sammen på telefoner og åbne på større skærme (de fleste kortforklaringer
    // ligger nu bag et "?", så de, der er tilbage, er kort, der selv er en forklaring).
    const folds = await page.evaluate(() => [...document.querySelectorAll('details.fold')].map(d => d.open));
    expect(folds.length).toBeGreaterThanOrEqual(4);
    expect(folds.every(open => open === !phone)).toBe(true);
});

test('budget: en post tilføjes i dialogen, og siden står som diagram, kategorier, Denne måned og 50/30/20', async ({ page }) => {
    await page.goto('/index.html');
    await page.getByRole('button', { name: 'Budget', exact: true }).click();
    await page.locator('.category-row', { hasText: 'Bolig' }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: '+ Tilføj post' }).click();
    await dialog.getByLabel('Navn på post').fill('Husleje');
    await dialog.getByLabel('Beløb i kroner').fill('4500*2');
    await dialog.getByLabel('Beløb i kroner').press('Tab');   // regnes ud, når feltet forlades
    await dialog.getByLabel('Hvor ofte betales posten').selectOption('3');
    await expect(dialog.locator('.dialog-total strong')).toHaveText('3.000 kr.');
    await dialog.getByRole('button', { name: 'Færdig' }).click();
    await expect(page.locator('#budgetSumDisplay')).toHaveText('3.000 kr.');

    // Rækkefølgen: diagrammet (med nøgletallene) øverst, så kategorierne, Denne måned og 50/30/20-reglen.
    const tops = await page.evaluate(() => [
        document.getElementById('budgetChart').closest('.panel'), document.getElementById('budgetCategoriesPanel'),
        document.getElementById('budgetSpendPanel'), document.getElementById('ruleBehov').closest('.panel')
    ].map(n => n.getBoundingClientRect().top));
    expect(tops).toEqual([...tops].sort((x, y) => x - y));
    expect(new Set(tops).size).toBe(4);
    // To kolonner: Behov til venstre, Ønsker og Opsparing under hinanden til højre.
    const [behov, onsker, opsparing] = await page.locator('#budgetCategoryList .category-group').evaluateAll(gs => gs.map(g => g.getBoundingClientRect()).map(r => ({left: Math.round(r.left), top: Math.round(r.top), bottom: Math.round(r.bottom)})));
    expect(onsker.left).toBeGreaterThan(behov.left);
    expect(opsparing.left).toBe(onsker.left);
    expect(opsparing.top).toBeGreaterThanOrEqual(onsker.bottom);

    // Kategorierne kan foldes sammen, og valget huskes.
    const toggle = page.locator('#budgetCategoriesPanel .panel-toggle');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#budgetCategoryList')).toBeHidden();
    await page.reload();
    await page.evaluate(() => showSection('budget'));
    await expect(page.locator('#budgetCategoryList')).toBeHidden();
});

test('budget: under "Samlet beløb" står, hvad der er tilbage, også mens et dansk tal skrives', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => localStorage.setItem('budgetItems', JSON.stringify({catBolig:[{label:'Husleje', amount:9200}], catMad:[{label:'Dagligvarer', amount:3800}], catOpsparing:[{label:'Aktier', amount:5500}]})));
    await page.reload();
    await page.evaluate(() => showSection('budget'));
    const field = page.locator('#budgetTotalInput');
    const note = page.locator('#budgetTotalLeft');
    await expect(note).toBeHidden();   // intet samlet beløb endnu

    // "28.400" holdes tilbage af talfelterne, til man er færdig; svaret følger alligevel med.
    await field.fill('28.400');
    await expect(note).toHaveText('9.900 kr. tilbage, når budgettets 18.500 kr. er trukket fra.');
    await expect(page.locator('#budgetRemaining')).toHaveText('9.900 kr.');
    await field.press('Tab');
    await expect(field).toHaveValue('28400');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('budgetData')).budgetTotalInput)).toBe('28400');

    await field.fill('17000');
    await expect(note).toHaveText('1.500 kr. over – budgettet er på 18.500 kr.');
    await expect(note).toHaveClass(/hint-warning/);
    await expect(page.locator('#budgetRemaining')).toHaveText('-1.500 kr.');

    await field.fill('');
    await expect(note).toBeHidden();
    await expect(page.locator('#budgetRemaining')).toHaveText('–');
});

test('budget: en udgift lægges ind og vises som en bjælke i Denne måned, kan slettes og fortrydes @mobil', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        localStorage.setItem('hasSeenIntroBanner', 'true');
        localStorage.setItem('budgetItems', JSON.stringify({catMad: [{label: 'Dagligvarer', amount: 3800, freq: 1}], catBolig: [{label: 'Husleje', amount: 9000, freq: 1}]}));
    });
    await page.reload();
    await page.evaluate(() => showSection('budget'));
    const panel = page.locator('#budgetSpendPanel');
    await expect(panel).toContainText('Ingen udgifter');

    await panel.getByRole('button', { name: '+ Tilføj udgift' }).click();
    let dialog = page.getByRole('dialog', { name: 'Ny udgift' });
    const amount = dialog.getByLabel('Beløb');
    await expect(amount).toBeFocused();
    await expect(dialog.getByLabel('Dato')).toHaveValue(await page.evaluate(() => todayIso()));
    // iPhone zoomer ind i felter under 16 px.
    expect(await amount.evaluate(n => parseFloat(getComputedStyle(n).fontSize))).toBeGreaterThanOrEqual(16);
    await amount.fill('3000+1000');
    await dialog.getByLabel('Kategori').selectOption({ label: 'Mad & dagligvarer' });
    await expect(dialog.locator('.expense-status')).toContainText('over budget');
    await dialog.getByLabel('Note (valgfri)').fill('Storindkøb');
    await dialog.getByRole('button', { name: 'Gem udgift' }).click();
    await expect(dialog).toBeHidden();

    // Bjælken: brugt af budgettet, og over budget med tekst og ikon - ikke kun farve.
    const row = panel.locator('.spend-row', { hasText: 'Mad & dagligvarer' });
    await expect(row).toContainText('4.000 af 3.800 kr.');
    await expect(row).toContainText('200 kr. over budget');
    await expect(row).toHaveClass(/is-over/);
    await expect(row.locator('svg.spend-icon')).toHaveCount(1);
    await expect(panel.locator('.spend-total')).toHaveText('4.000 kr.');
    expect(await page.evaluate(() => readLocalData().budgetExpenses.length)).toBe(1);   // med i backupfilen

    // Kategoriens udgifter: slet med fortryd - "Fortryd" kan trykkes på, mens dialogen er åben.
    await row.click();
    dialog = page.getByRole('dialog', { name: /Mad & dagligvarer/ });
    await expect(dialog).toContainText('Storindkøb');
    await dialog.getByRole('button', { name: /^Slet udgift/ }).click();
    await expect(dialog).toContainText('Ingen udgifter');
    await page.locator('.toast', { hasText: 'er slettet' }).getByRole('button', { name: 'Fortryd' }).click();
    await expect(dialog).toContainText('Storindkøb');
    await dialog.getByRole('button', { name: 'Færdig' }).click();
    await expect(row).toContainText('4.000 af 3.800 kr.');
});

test('budget: faste udgifter står i deres kategorier og kan rettes kun i måneden eller fra nu af @mobil', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-08T10:00:00'));
    await page.goto('/index.html');
    await page.evaluate(() => {
        localStorage.setItem('hasSeenIntroBanner', 'true');
        localStorage.setItem('budgetItems', JSON.stringify({
            catBolig: [{label: 'Husleje', amount: 8500, freq: 1}],
            catMad: [{label: 'Dagligvarer', amount: 3800, freq: 1}],
            catTelefoni: [{label: 'Internet', amount: 299, freq: 1}, {label: 'Mobilforsikring', amount: 1200, freq: 12}]
        }));
        localStorage.setItem('budgetExpenses', JSON.stringify([{id: 'a1', date: '2026-12-03', cat: 'catMad', amount: 450, note: 'Netto'}]));
    });
    await page.reload();
    await page.evaluate(() => showSection('budget'));
    const panel = page.locator('#budgetSpendPanel');

    // Et budget fra før virker som før - med et tip om faste udgifter.
    await expect(panel.locator('.spend-total')).toHaveText('450 kr.');
    await panel.getByRole('button', { name: 'Vælg faste udgifter' }).click();
    let dialog = page.getByRole('dialog', { name: 'Vælg faste udgifter' });
    // Posterne i de kategorier, hvor regningerne plejer at være faste, er valgt fra start.
    await expect(dialog.getByRole('checkbox', { name: /Husleje/ })).toBeChecked();
    await expect(dialog.getByRole('checkbox', { name: /Mobilforsikring/ })).toBeChecked();
    await expect(dialog.getByRole('checkbox', { name: /Dagligvarer/ })).not.toBeChecked();
    await expect(dialog.locator('.choose-total')).toHaveText('3 faste udgifter8.899 kr. pr. måned');
    await dialog.getByRole('button', { name: 'Gem' }).click();

    // De tæller med som brugt (forsikringen med 100 kr. af 1.200 kr. om året) i deres egne kategorier -
    // der er ingen samlet række for de faste.
    await expect(panel.locator('.spend-total')).toHaveText('9.349 kr.');
    await expect(panel.locator('.spend-tip')).toHaveCount(0);
    await expect(panel.locator('.spend-row .spend-name')).toHaveText(['Bolig', 'Mad & dagligvarer', 'Telefoni og internet']);
    await expect(panel.locator('.spend-row', { hasText: 'Bolig' })).toContainText('Hele budgettet er brugt · alt er fast');
    await expect(panel.locator('.spend-split-legend')).toHaveText('Faste 8.899 kr.Skrevet ind 450 kr.');

    // I kategorien står de faste med de andre udgifter, med "Fast" og ✕. Snittet kommer, når måneden er omme.
    await panel.locator('.spend-row', { hasText: 'Telefoni og internet' }).click();
    dialog = page.getByRole('dialog', { name: 'Telefoni og internet · december' });
    await expect(dialog.locator('.fixed-tag')).toHaveCount(2);
    await expect(dialog.getByRole('button', { name: /^Fjern fast udgift/ })).toHaveCount(2);
    await expect(dialog.locator('.cat-avg')).toHaveText('Snittet pr. måned kommer, når december er omme.');

    // Internet koster mere i december: kun denne måned - budgettet er uændret.
    await dialog.getByRole('button', { name: /^Ret fast udgift: Internet/ }).click();
    let edit = page.getByRole('dialog', { name: 'Internet · december', exact: true });
    await expect(edit.getByRole('radio', { name: /^Kun denne måned/ })).toBeChecked();
    await edit.getByLabel('Beløb i december').fill('349');
    await edit.getByRole('button', { name: 'Gem' }).click();
    await expect(dialog.locator('.expense-item', { hasText: 'Internet' })).toContainText('349 kr.');
    await expect(dialog.locator('.cat-month-head')).toHaveText('449 kr.af 399 kr.');
    expect(await page.evaluate(() => loadBudgetItems().catTelefoni[0].amount)).toBe(299);

    // Fra nu af: posten i budgettet får det nye beløb - med fortryd.
    await dialog.getByRole('button', { name: /^Ret fast udgift: Internet/ }).click();
    edit = page.getByRole('dialog', { name: 'Internet · december', exact: true });
    await edit.getByLabel('Beløb i december').fill('319');
    await edit.getByRole('radio', { name: /^Denne og alle kommende måneder/ }).check();
    await expect(edit).toContainText('Posten i budgettet rettes til 319 kr. pr. måned.');
    await edit.getByRole('button', { name: 'Gem' }).click();
    await expect(dialog.locator('.cat-month-head')).toHaveText('419 kr.af 419 kr.');
    expect(await page.evaluate(() => loadBudgetItems().catTelefoni[0].amount)).toBe(319);
    await page.locator('.toast', { hasText: 'Internet er rettet til 319 kr. pr. måned fra december.' }).getByRole('button', { name: 'Fortryd' }).click();
    await expect(dialog.locator('.cat-month-head')).toHaveText('449 kr.af 399 kr.');
    expect(await page.evaluate(() => loadBudgetItems().catTelefoni[0].amount)).toBe(299);
    await dialog.getByRole('button', { name: 'Færdig' }).click();
    await expect(panel.locator('.spend-row', { hasText: 'Telefoni og internet' })).toContainText('50 kr. over budget · alt er fast');

    // I budgettet kan "Fast udgift" slås fra igen - så er den væk fra måneden.
    await page.evaluate(() => openCategoryDialog('catBolig'));
    dialog = page.getByRole('dialog', { name: 'Bolig' });
    await dialog.getByRole('checkbox', { name: 'Fast udgift – tæller med hver måned' }).uncheck();
    await dialog.getByRole('button', { name: 'Færdig' }).click();
    await expect(panel.locator('.spend-row .spend-name')).toHaveText(['Mad & dagligvarer', 'Telefoni og internet']);
    await expect(panel.locator('.spend-total')).toHaveText('899 kr.');

    // Med i backupfilen, og intet tælles dobbelt, når appen åbnes igen.
    expect(await page.evaluate(() => readLocalData().budgetExpenses.filter(e => e.fixed).length)).toBe(2);
    await page.reload();
    await page.evaluate(() => showSection('budget'));
    await expect(panel.locator('.spend-total')).toHaveText('899 kr.');
    expect(await page.evaluate(() => loadExpenses().filter(e => e.fixed).length)).toBe(2);
});

test('budget: ✕ på en fast udgift spørger, om den kun skal væk i måneden eller fra nu af - begge med fortryd @mobil', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-08T10:00:00'));
    await page.goto('/index.html');
    await page.evaluate(() => {
        localStorage.setItem('hasSeenIntroBanner', 'true');
        localStorage.setItem('budgetItems', JSON.stringify({catAbonnementer: [
            {label: 'Netflix', amount: 129, freq: 1, id: 'p-nf', fixed: true, fixedFrom: '2026-10'},
            {label: 'Spotify', amount: 119, freq: 1, id: 'p-sp', fixed: true, fixedFrom: '2026-10'}
        ]}));
    });
    await page.reload();
    await page.evaluate(() => showSection('budget'));
    const panel = page.locator('#budgetSpendPanel');
    await expect(panel.locator('.spend-total')).toHaveText('248 kr.');
    await panel.locator('.spend-row', { hasText: 'Abonnementer & streaming' }).click();
    const dialog = page.getByRole('dialog', { name: 'Abonnementer & streaming · december' });

    // Kun denne måned: væk fra listen, kan fortrydes - og medregnes igen bagefter.
    await dialog.getByRole('button', { name: 'Fjern fast udgift: Netflix' }).click();
    let ask = page.getByRole('dialog', { name: 'Fjern Netflix?' });
    await expect(ask).toContainText('Netflix er en fast udgift på 129 kr. pr. måned i Abonnementer & streaming.');
    await ask.getByRole('button', { name: /^Kun denne måned/ }).click();
    await expect(ask).toBeHidden();
    await expect(dialog.locator('.expense-item')).toHaveText([/Spotify/]);
    await expect(dialog.locator('.expense-removed')).toContainText('Fjernet i december: Netflix');
    await expect(panel.locator('.spend-total')).toHaveText('119 kr.');
    await page.locator('.toast', { hasText: 'Netflix er fjernet i december.' }).getByRole('button', { name: 'Fortryd' }).click();
    await expect(dialog.locator('.expense-item')).toHaveCount(2);
    await dialog.getByRole('button', { name: 'Fjern fast udgift: Netflix' }).click();
    await page.getByRole('dialog', { name: 'Fjern Netflix?' }).getByRole('button', { name: /^Kun denne måned/ }).click();
    await dialog.getByRole('button', { name: 'Medregn Netflix i december igen' }).click();
    await expect(dialog.locator('.expense-item')).toHaveCount(2);
    await expect(dialog.locator('.expense-removed')).toHaveCount(0);

    // Denne og alle kommende: posten stopper fra december og bliver i budgettet - med fortryd.
    const spotify = () => page.evaluate(() => loadBudgetItems().catAbonnementer[1]);
    await dialog.getByRole('button', { name: 'Fjern fast udgift: Spotify' }).click();
    ask = page.getByRole('dialog', { name: 'Fjern Spotify?' });
    await expect(ask.getByRole('button', { name: /^Denne og alle kommende måneder/ })).toContainText('November og før er uændret, og posten bliver i budgettet.');
    await ask.getByRole('button', { name: /^Denne og alle kommende måneder/ }).click();
    await expect(dialog.locator('.expense-item')).toHaveText([/Netflix/]);
    await expect(dialog.locator('.expense-removed')).toHaveCount(0);
    expect(await spotify()).toEqual({label: 'Spotify', amount: 119, freq: 1, id: 'p-sp', fixed: true, fixedFrom: '2026-10', fixedUntil: '2026-11'});
    await page.locator('.toast', { hasText: 'Spotify er fjernet fra december og frem.' }).getByRole('button', { name: 'Fortryd' }).click();
    await expect(dialog.locator('.expense-item')).toHaveCount(2);
    expect((await spotify()).fixedUntil).toBeUndefined();
    await dialog.getByRole('button', { name: 'Fjern fast udgift: Spotify' }).click();
    await page.getByRole('dialog', { name: 'Fjern Spotify?' }).getByRole('button', { name: /^Denne og alle kommende måneder/ }).click();
    await dialog.getByRole('button', { name: 'Færdig' }).click();
    await expect(panel.locator('.spend-total')).toHaveText('129 kr.');

    // November er uændret.
    await page.locator('#spendPrev').click();
    await expect(page.locator('#spendTitle')).toHaveText('November 2026');
    await expect(panel.locator('.spend-total')).toHaveText('248 kr.');

    // I budgettet står posten stadig, men er ikke længere fast.
    await page.evaluate(() => openCategoryDialog('catAbonnementer'));
    const budget = page.getByRole('dialog', { name: 'Abonnementer & streaming' });
    const boxes = budget.getByRole('checkbox', { name: 'Fast udgift – tæller med hver måned' });
    await expect(boxes.nth(0)).toBeChecked();
    await expect(boxes.nth(1)).not.toBeChecked();
    await expect(budget.locator('.dialog-total strong')).toHaveText('248 kr.');
    await budget.getByRole('button', { name: 'Færdig' }).click();

    // Åbnes appen igen, kommer Spotify ikke tilbage i december.
    await page.reload();
    await page.evaluate(() => showSection('budget'));
    await expect(panel.locator('.spend-total')).toHaveText('129 kr.');
});

test('budget: en kategori viser sit snit pr. måned - hele måneder, hvor der er skrevet udgifter ind, med de faste @mobil', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-08T10:00:00'));
    await page.goto('/index.html');
    await page.evaluate(() => {
        localStorage.setItem('hasSeenIntroBanner', 'true');
        localStorage.setItem('budgetItems', JSON.stringify({
            catTransport: [{label: 'Rejsekort', amount: 600, freq: 1, id: 'p-kort', fixed: true, fixedFrom: '2026-08'}, {label: 'Benzin', amount: 900, freq: 1}]
        }));
        localStorage.setItem('budgetExpenses', JSON.stringify([
            {id: 'a1', date: '2026-10-14', cat: 'catTransport', amount: 515, note: 'Shell'},
            {id: 'a2', date: '2026-11-14', cat: 'catTransport', amount: 455, note: 'Shell'},
            {id: 'a3', date: '2026-11-20', cat: 'catMad', amount: 300},
            {id: 'a4', date: '2026-12-05', cat: 'catTransport', amount: 420, note: 'Shell'}
        ]));
    });
    await page.reload();
    await page.evaluate(() => showSection('budget'));
    await page.locator('#budgetSpendPanel .spend-row', { hasText: 'Transport' }).click();
    const dialog = page.getByRole('dialog', { name: 'Transport · december' });
    // Oktober og november: (600 + 515 + 600 + 455) / 2. August og september har kun rejsekortet og tæller ikke,
    // og december er ikke omme.
    await expect(dialog.locator('.cat-avg > strong')).toHaveText('1.085 kr.');
    await expect(dialog.locator('.cat-avg-sub')).toHaveText('Snit af 2 måneder, faste udgifter med. December kommer med, når den er omme.');
    await expect(dialog.locator('.expense-item')).toHaveText([/Shell\s*420 kr\./, /Rejsekort\s*Fast\s*600 kr\./]);
});

test('budget: Studie & skole er en kategori under Behov - men står ikke to gange, hvis man selv har lavet den', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => showSection('budget'));
    const behov = await page.locator('#budgetCategoryList .category-group').first().locator('.cat-name').allTextContents();
    expect(behov.indexOf('Studie & skole')).toBe(behov.indexOf('Børn') + 1);
    await page.locator('.category-row', { hasText: 'Studie & skole' }).click();
    const dialog = page.getByRole('dialog', { name: 'Studie & skole' });
    await expect(dialog).toContainText('Fx bøger, kurser, skolepenge, efterskole, studieture.');
    await dialog.getByRole('button', { name: 'Færdig' }).click();
    await page.locator('#budgetSpendPanel').getByRole('button', { name: '+ Tilføj udgift' }).click();
    const add = page.getByRole('dialog', { name: 'Ny udgift' });
    await expect(add.getByLabel('Kategori').locator('optgroup[label="Behov"] option', { hasText: 'Studie & skole' })).toHaveCount(1);
    await add.getByRole('button', { name: 'Annullér' }).click();
    // "Vælg faste udgifter" ligger ved kategorierne.
    await page.locator('#budgetCategoriesPanel').getByRole('button', { name: 'Vælg faste udgifter' }).click();
    await expect(page.getByRole('dialog', { name: 'Vælg faste udgifter' })).toBeVisible();
    await page.keyboard.press('Escape');

    // Har man selv lavet "Studie/skole" før, står kategorien kun én gang - ens egen, med dens poster.
    await page.evaluate(() => {
        localStorage.setItem('budgetCustomCategories', JSON.stringify([{id: 'custom-1', label: 'Studie/skole', group: 'behov', color: '#B98D5E'}]));
        localStorage.setItem('budgetItems', JSON.stringify({'custom-1': [{label: 'Bøger', amount: 300, freq: 1}]}));
    });
    await page.reload();
    await page.evaluate(() => showSection('budget'));
    await expect(page.locator('.category-row', { hasText: /Studie/ })).toHaveCount(1);
    await expect(page.locator('.category-row', { hasText: /Studie/ })).toContainText('Studie/skole');
    await expect(page.locator('#budgetSumDisplay')).toHaveText('300 kr.');
});

test('Oversigt: Denne måned viser forbruget med de faste udgifter, den kategori, der er tættest på grænsen, og åbner Budget', async ({ page }) => {
    await page.goto('/index.html');
    await expect(page.locator('#ovSpend')).toBeHidden();                   // intet budget og ingen udgifter
    await page.evaluate(() => {
        localStorage.setItem('budgetItems', JSON.stringify({
            catBolig: [{label: 'Husleje', amount: 8000, freq: 1, id: 'p1', fixed: true, fixedFrom: monthOf(todayIso())}],
            catToej: [{label: 'Tøj', amount: 500, freq: 1}]
        }));
        localStorage.setItem('budgetExpenses', JSON.stringify([{id: 'a1', date: todayIso(), cat: 'catToej', amount: 450}]));
    });
    await page.reload();
    const card = page.locator('#ovSpend');
    await expect(card.locator('.ov-spend-total')).toHaveText('8.450 kr. af 8.500 kr.');
    await expect(card.locator('.spend-split-legend')).toHaveText('Faste 8.000 kr.Skrevet ind 450 kr.Tilbage 50 kr.');
    await expect(card.locator('.ov-spend-watch')).toHaveText('Tættest på grænsen: Tøj & sko, 50 kr. tilbage');

    // En udgift lagt ind herfra ses med det samme - over budget med ikon og tekst.
    await card.getByRole('button', { name: '+ Tilføj udgift' }).click();
    const dialog = page.getByRole('dialog', { name: 'Ny udgift' });
    await dialog.getByLabel('Beløb').fill('100');
    await dialog.getByLabel('Kategori').selectOption({ label: 'Tøj & sko' });
    await dialog.getByRole('button', { name: 'Gem udgift' }).click();
    await expect(card.locator('.ov-spend-watch')).toHaveText('Over budget: Tøj & sko, 50 kr. over');
    await expect(card.locator('.ov-spend-watch svg.spend-icon')).toHaveCount(1);

    await card.getByRole('button', { name: 'Se Denne måned i Budget' }).click();
    await expect(page.locator('#budgetSpendPanel')).toBeInViewport();
});

test('på telefonen: Oversigt springer "Tættest på grænsen" over, men ikke "Over budget", og Kategorier har luft over sig i Budget @mobil', async ({ page }) => {
    const phone = page.viewportSize().width <= 640;
    await page.goto('/index.html');
    await page.evaluate(() => {
        localStorage.setItem('hasSeenIntroBanner', 'true');
        localStorage.setItem('budgetItems', JSON.stringify({catBolig: [{label: 'Husleje', amount: 8000, freq: 1}], catToej: [{label: 'Tøj', amount: 500, freq: 1}]}));
        localStorage.setItem('budgetExpenses', JSON.stringify([{id: 'a1', date: todayIso(), cat: 'catToej', amount: 450}]));
    });
    await page.reload();
    const watch = page.locator('#ovSpend .ov-spend-watch');
    await expect(watch).toHaveText('Tættest på grænsen: Tøj & sko, 50 kr. tilbage');
    if(phone) await expect(watch).toBeHidden(); else await expect(watch).toBeVisible();

    await page.evaluate(() => {
        localStorage.setItem('budgetExpenses', JSON.stringify([{id: 'a1', date: todayIso(), cat: 'catToej', amount: 550}]));
    });
    await page.reload();
    await expect(watch).toHaveText('Over budget: Tøj & sko, 50 kr. over');
    await expect(watch).toBeVisible();

    // Samme afstand mellem alle kortene i Budget - også mellem Årlig opsparing og Kategorier.
    await page.evaluate(() => showSection('budget'));
    const gap = await page.evaluate(() => {
        const above = document.getElementById('budgetYearlySavings').closest('.stat').getBoundingClientRect().bottom;
        const below = document.getElementById('budgetCategoriesPanel').getBoundingClientRect().top;
        const spend = document.getElementById('budgetSpendPanel').getBoundingClientRect().top;
        const cats = document.getElementById('budgetCategoriesPanel').getBoundingClientRect().bottom;
        return {stats: Math.round(below - above), panels: Math.round(spend - cats)};
    });
    expect(gap.stats).toBeGreaterThan(0);
    if(phone) expect(gap.stats).toBe(gap.panels);
});

test('budget: udgifter med øre vises med øre, brugt og tilbage giver budgettet, og en slettet kategori siges ligeud @mobil', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        localStorage.setItem('hasSeenIntroBanner', 'true');
        localStorage.setItem('budgetItems', JSON.stringify({catMad: [{label: 'Dagligvarer', amount: 3800, freq: 1}]}));
        const day = todayIso();
        localStorage.setItem('budgetExpenses', JSON.stringify([
            {id: 'a1', date: day, cat: 'catMad', amount: 412.75, note: 'Rema'},
            {id: 'a2', date: day, cat: 'catSlettet', amount: 300, note: 'Gammel'}
        ]));
    });
    await page.reload();
    await page.evaluate(() => showSection('budget'));
    const panel = page.locator('#budgetSpendPanel');

    // Regnestykket viser kroner og øre, som de gemmes - ikke rundet op til hele kroner.
    await panel.getByRole('button', { name: '+ Tilføj udgift' }).click();
    const dialog = page.getByRole('dialog', { name: 'Ny udgift' });
    await dialog.getByLabel('Beløb').fill('10,25+2,25');
    await expect(dialog.locator('.calc-hint')).toHaveText('= 12,5');
    await dialog.getByRole('button', { name: 'Annullér' }).click();

    // Summerne i hele kroner, der passer sammen: 413 brugt + 3.387 tilbage = 3.800.
    const row = panel.locator('.spend-row', { hasText: 'Mad & dagligvarer' });
    await expect(row).toContainText('413 af 3.800 kr.');
    await expect(row).toContainText('3.387 kr. tilbage');
    // Den enkelte udgift med øre.
    await row.click();
    const cat = page.getByRole('dialog', { name: /Mad & dagligvarer/ });
    await expect(cat.locator('.expense-sum')).toHaveText('412,75 kr.');
    await cat.getByRole('button', { name: 'Færdig' }).click();

    // En udgift i en kategori, der ikke findes længere.
    const gone = panel.locator('.spend-row', { hasText: 'Ukendt kategori' });
    await expect(gone).toContainText('Kategorien er slettet');
});

test('budget: står appen åben ind i en ny måned, følger Denne måned med @mobil', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-11-30T23:58:00') });
    await page.goto('/index.html');
    await page.evaluate(() => {
        localStorage.setItem('hasSeenIntroBanner', 'true');
        localStorage.setItem('budgetExpenses', JSON.stringify([{id: 'n1', date: '2026-11-30', cat: 'catMad', amount: 100}]));
    });
    await page.reload();
    await page.evaluate(() => showSection('budget'));
    await expect(page.locator('#spendMonth')).toHaveText('November 2026');
    await page.clock.runFor('05:00');
    // Telefonen vækker appen: siden bliver synlig igen.
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.locator('#spendTitle')).toHaveText('Denne måned');
    await expect(page.locator('#spendMonth')).toHaveText('December 2026');
});

/** Budget med to kategorier og en udgift i december 2026; uret står på en dag i december. */
async function budgetInDecember(page, extra = {}){
    await page.clock.setFixedTime(new Date('2026-12-28T10:00:00'));
    await page.goto('/index.html');
    await page.evaluate(extra => {
        localStorage.setItem('hasSeenIntroBanner', 'true');
        localStorage.setItem('budgetItems', JSON.stringify({catMad: [{label: 'Dagligvarer', amount: 3800, freq: 1}], catToej: [{label: 'Tøj', amount: 500, freq: 1}]}));
        localStorage.setItem('budgetExpenses', JSON.stringify([{id: 'd1', date: '2026-12-10', cat: 'catMad', amount: 4000, note: 'Jul'}, {id: 'd2', date: '2026-12-12', cat: 'catToej', amount: 400}]));
        Object.entries(extra).forEach(([key, value]) => localStorage.setItem(key, JSON.stringify(value)));
    }, extra);
    await page.reload();
    await page.evaluate(() => showSection('budget'));
}

/** Åbner appen igen på en ny dag, i Budget. */
async function reopenBudget(page, day){
    await page.clock.setFixedTime(new Date(day + 'T10:00:00'));
    await page.reload();
    await page.evaluate(() => showSection('budget'));
}

/** Retter den første post i en kategori i Budget. */
async function setBudgetPost(page, category, amount){
    await page.evaluate(label => openCategoryDialog(getBudgetCategories().find(c => c.label === label).id), category);
    const dialog = page.getByRole('dialog', { name: category });
    await dialog.getByLabel('Beløb i kroner').first().fill(String(amount));
    await dialog.getByRole('button', { name: 'Færdig' }).click();
    await expect(dialog).toBeHidden();
}

test('budget: december måles mod decembers budget, når budgettet ændres i det nye år - også efter flere måneder @mobil', async ({ page }) => {
    await budgetInDecember(page);
    const panel = page.locator('#budgetSpendPanel');
    const mad = panel.locator('.spend-row', { hasText: 'Mad & dagligvarer' });
    await expect(mad).toContainText('200 kr. over budget');
    await expect(panel.locator('.budget-note')).toHaveCount(0);                          // denne måned: budgettet, som det er nu
    // En ændring i december gælder for december.
    await setBudgetPost(page, 'Mad & dagligvarer', 3900);
    await expect(mad).toContainText('4.000 af 3.900 kr.');

    // Januar: budgettet hæves. December er uændret.
    await reopenBudget(page, '2027-01-03');
    await setBudgetPost(page, 'Mad & dagligvarer', 4300);
    await page.locator('#spendPrev').click();
    await expect(page.locator('#spendTitle')).toHaveText('December 2026');
    await expect(mad).toContainText('4.000 af 3.900 kr.');
    await expect(mad).toContainText('100 kr. over budget');
    await expect(panel.locator('.spend-total-sub')).toContainText('brugt af 4.400 kr. i budgettet');
    await expect(panel.locator('.budget-note')).toHaveText('Målt mod budgettet, som det var i december 2026.');
    // Dialogen og en ny udgift i december regner også med decembers budget.
    await mad.click();
    const dialog = page.getByRole('dialog', { name: 'Mad & dagligvarer · december 2026' });
    await expect(dialog.locator('.cat-month-head')).toHaveText('4.000 kr.af 3.900 kr.');
    await dialog.getByRole('button', { name: '+ Tilføj udgift' }).click();
    const add = page.getByRole('dialog', { name: 'Ny udgift' });
    await expect(add.locator('.expense-status')).toContainText('4.000 af 3.900 kr.');
    await add.getByLabel('Dato').fill('2027-01-03');
    await expect(add.locator('.expense-status')).toContainText('0 af 4.300 kr.');
    await add.getByRole('button', { name: 'Annullér' }).click();
    await dialog.getByRole('button', { name: 'Færdig' }).click();

    // Appen åbnes først igen i maj, og budgettet ændres dér: januar til april har januars budget.
    await reopenBudget(page, '2027-05-20');
    await setBudgetPost(page, 'Mad & dagligvarer', 5000);
    expect(await page.evaluate(() => ['2026-12', '2027-01', '2027-04', '2027-05'].map(m => budgetInMonth(loadBudgetHistory(), m).budget.catMad))).toEqual([3900, 4300, 4300, 5000]);
    expect(await page.evaluate(() => loadBudgetHistory().map(h => h.date))).toEqual(['2026-12-01', '2027-01-01', '2027-05-01']);
});

test('budget: står appen åben hen over nytår, gælder en ændring i januar kun fra januar @mobil', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-31T23:50:00') });
    await page.goto('/index.html');
    await page.evaluate(() => {
        localStorage.setItem('hasSeenIntroBanner', 'true');
        localStorage.setItem('budgetItems', JSON.stringify({catMad: [{label: 'Dagligvarer', amount: 3800, freq: 1}]}));
        localStorage.setItem('budgetExpenses', JSON.stringify([{id: 'd1', date: '2026-12-10', cat: 'catMad', amount: 3700}]));
    });
    await page.reload();
    await page.evaluate(() => showSection('budget'));
    await page.clock.runFor('15:00');
    // Budgettet sænkes uden at siden er genindlæst eller har været skjult.
    await setBudgetPost(page, 'Mad & dagligvarer', 3000);
    await expect(page.locator('#spendMonth')).toHaveText('Januar 2027');
    await page.locator('#spendPrev').click();
    await expect(page.locator('#budgetSpendPanel .spend-row')).toContainText('3.700 af 3.800 kr.');
    await expect(page.locator('#budgetMonthsPanel .months-sub')).toHaveText('i snit pr. måned · over budget i 0 af 1 måned');
});

test('budget: Måned for måned viser hver måned mod sit eget budget, en kategori over tid og skjuler beløbene @mobil', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2027-02-10T10:00:00'));
    await page.goto('/index.html');
    await page.evaluate(() => {
        localStorage.setItem('hasSeenIntroBanner', 'true');
        localStorage.setItem('budgetItems', JSON.stringify({
            catBolig: [{label: 'Husleje', amount: 8000, freq: 1, id: 'p-leje', fixed: true, fixedFrom: '2026-10'}],
            catMad: [{label: 'Dagligvarer', amount: 4200, freq: 1}]
        }));
        localStorage.setItem('budgetHistory', JSON.stringify([
            {date: '2026-12-01', budget: {catBolig: 8000, catMad: 3800}, at: 1}, {date: '2027-01-01', budget: {catBolig: 8000, catMad: 4200}, at: 2}]));
        localStorage.setItem('budgetExpenses', JSON.stringify([
            ['2026-10-05', 3500], ['2026-11-05', 4000], ['2026-12-05', 4000], ['2027-01-05', 4000], ['2027-02-03', 600]
        ].map(([date, amount], i) => ({id: 'm' + i, date, cat: 'catMad', amount, note: 'Netto'}))));
    });
    await page.reload();
    await page.evaluate(() => showSection('budget'));
    const panel = page.locator('#budgetMonthsPanel');
    await expect(page.locator('#monthsRange')).toHaveText('Oktober 2026 – februar 2027');
    // Snittet er af de fire hele måneder. Februar er i gang og tæller ikke med.
    await expect(panel.locator('.months-total')).toHaveText('11.875 kr.');
    await expect(panel.locator('.months-sub')).toHaveText('i snit pr. måned · over budget i 2 af 4 måneder');
    const cols = panel.locator('.months-col');
    await expect(cols).toHaveCount(5);
    // 4.000 kr. på mad er over decembers budget, men ikke over januars.
    await expect(cols.nth(2)).toHaveAttribute('aria-label', 'December 2026: 12.000 kr. af 11.800 kr. · 200 kr. over');
    await expect(cols.nth(2)).toHaveClass(/is-over/);
    await expect(cols.nth(3)).toHaveAttribute('aria-label', 'Januar 2027: 12.000 kr. af 12.200 kr. · 200 kr. under');
    await expect(cols.nth(4)).toHaveAttribute('aria-label', 'Februar 2027 (i gang): 8.600 kr. af 12.200 kr. · 3.600 kr. tilbage');
    await expect(cols.nth(4)).toHaveClass(/is-current/);
    await expect(panel.locator('.months-legend')).toContainText('Februar er i gang');
    // Oktober og november har intet gemt budget: stiplet, og det siges.
    await expect(panel.locator('.months-budget.is-guess')).toHaveCount(2);
    await expect(panel.locator('.budget-note')).toHaveText('Budgettet før december 2026 er ikke gemt (stiplet). De måneder er målt mod budgettet fra december.');

    // Et tryk på en måned viser dens tal, og "Se" åbner den i Denne måned.
    await expect(panel.locator('.months-pick-name')).toHaveText('Januar 2027');
    // Med tastaturet bliver man stående på måneden (Safari giver ikke en knap fokus ved et tryk).
    await cols.nth(2).focus();
    await page.keyboard.press('Enter');
    await expect(panel.locator('.months-pick')).toContainText('af 11.800 kr. · 200 kr. over');
    await expect(panel.locator('.months-pick svg.spend-icon')).toHaveCount(1);
    await expect(cols.nth(2)).toBeFocused();
    await panel.getByRole('button', { name: 'Se december' }).click();
    await expect(page.locator('#spendTitle')).toHaveText('December 2026');
    await expect(page.locator('#budgetSpendPanel')).toBeInViewport();

    // Én kategori i grafen.
    await panel.getByLabel('Kategori i grafen').selectOption({ label: 'Mad & dagligvarer' });
    await expect(panel.locator('.months-total')).toHaveText('3.875 kr.');
    await expect(cols.nth(3)).toHaveAttribute('aria-label', 'Januar 2027: 4.000 kr. af 4.200 kr. · 200 kr. under');

    // Og i kategoriens dialog, hvor et tryk skifter måned.
    await page.locator('#budgetSpendPanel .spend-row', { hasText: 'Mad & dagligvarer' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('.dialog-title')).toHaveText('Mad & dagligvarer · december 2026');
    await expect(dialog.locator('.cat-avg > strong')).toHaveText('3.875 kr.');
    await dialog.getByRole('button', { name: /^Januar 2027:/ }).click();
    await expect(dialog.locator('.dialog-title')).toHaveText('Mad & dagligvarer · januar');
    await expect(dialog.locator('.cat-month-head')).toHaveText('4.000 kr.af 4.200 kr.');
    await expect(dialog.locator('.months-col[aria-pressed=true]')).toBeFocused();
    await expect(dialog.locator('.expense-item')).toHaveCount(1);
    await dialog.getByRole('button', { name: 'Færdig' }).click();

    // Skjul beløb: beløbene sløres, søjlerne og månederne kan stadig ses.
    await page.evaluate(() => setAmountsHidden(true));
    await expect(panel.locator('.months-total')).toHaveClass(/has-amount/);
    await expect(panel.locator('.months-pick strong')).toHaveClass(/has-amount/);
    await expect(panel.locator('.months-pick-sub .has-amount')).toHaveCount(1);
    await cols.nth(0).click();
    await expect(panel.locator('.months-pick strong')).toHaveClass(/has-amount/);
    await expect(panel.locator('.months-label.has-amount, .months-label .has-amount')).toHaveCount(0);
    // Siden kan ikke rulles sidelæns.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test('budget: måneder fra før budgettet blev gemt måles mod det ældste gemte, og grafen venter på den første hele måned', async ({ page }) => {
    await budgetInDecember(page, {budgetExpenses: [{id: 'd2', date: '2026-12-12', cat: 'catToej', amount: 400}]});
    const months = page.locator('#budgetMonthsPanel');
    await expect(months).toContainText('Grafen kommer, når december er omme.');
    await expect(months.locator('.months-col')).toHaveCount(0);
    await expect(months.getByLabel('Kategori i grafen')).toBeHidden();

    // En udgift i november: måneden er fra før, og det siges under tallene - også når budgettet ændres i januar.
    await page.evaluate(() => { saveExpenses(loadExpenses().concat([{id: 'n1', date: '2026-11-12', cat: 'catMad', amount: 3700}])); renderSpending(); });
    await reopenBudget(page, '2027-01-03');
    await setBudgetPost(page, 'Mad & dagligvarer', 3000);
    await page.evaluate(() => showSpendMonth('2026-11'));
    const panel = page.locator('#budgetSpendPanel');
    await expect(panel.locator('.spend-row')).toContainText('3.700 af 3.800 kr.');
    await expect(panel.locator('.budget-note')).toHaveText('Budgettet for november er ikke gemt. Måneden er målt mod budgettet fra december 2026.');
    await expect(months.locator('.months-col')).toHaveCount(3);

    // Uden udgifter er kortet helt væk.
    await page.evaluate(() => { saveExpenses([]); renderSpending(); });
    await expect(months).toBeHidden();
});

test('budget: slettes en egen kategori, står den stadig i de gamle måneder med sit budget - med fortryd @mobil', async ({ page }) => {
    await budgetInDecember(page, {
        budgetCustomCategories: [{id: 'custom-dyr', label: 'Kæledyr', group: 'onsker', color: '#B98D5E'}],
        budgetItems: {catMad: [{label: 'Dagligvarer', amount: 3800, freq: 1}], 'custom-dyr': [{label: 'Foder', amount: 400, freq: 1}]},
        budgetExpenses: [{id: 'd1', date: '2026-12-10', cat: 'catMad', amount: 3000}, {id: 'k1', date: '2026-12-11', cat: 'custom-dyr', amount: 320, note: 'Foder'}]
    });
    await reopenBudget(page, '2027-01-05');
    await page.evaluate(() => { saveExpenses(loadExpenses().concat([{id: 'k2', date: '2027-01-04', cat: 'custom-dyr', amount: 90}])); renderSpending(); openCategoryDialog('custom-dyr'); });
    await page.getByRole('dialog', { name: 'Kæledyr' }).getByRole('button', { name: 'Slet kategori' }).click();
    const confirm = page.getByRole('dialog', { name: 'Slet "Kæledyr"?' });
    await expect(confirm).toContainText('Kategorien og dens 1 post (400 kr. pr. måned) og 1 udgift i januar slettes. Udgifterne i tidligere måneder bliver stående.');
    await confirm.getByRole('button', { name: 'Slet kategori' }).click();
    const panel = page.locator('#budgetSpendPanel');
    await expect(panel).toContainText('Ingen udgifter i januar endnu.');
    await page.locator('.toast', { hasText: 'er slettet' }).getByRole('button', { name: 'Fortryd' }).click();
    await expect(panel.locator('.spend-row')).toContainText('90 af 400 kr.');
    await page.evaluate(() => openCategoryDialog('custom-dyr'));
    await page.getByRole('dialog', { name: 'Kæledyr' }).getByRole('button', { name: 'Slet kategori' }).click();
    await page.getByRole('dialog', { name: 'Slet "Kæledyr"?' }).getByRole('button', { name: 'Slet kategori' }).click();

    // December er, som den var.
    await page.evaluate(() => showSpendMonth('2026-12'));
    await expect(panel.locator('.spend-total-sub')).toHaveText('brugt af 4.200 kr. i budgettet');
    const row = panel.locator('.spend-row', { hasText: 'Kæledyr' });
    await expect(row).toContainText('320 af 400 kr.');
    await expect(row).toContainText('80 kr. tilbage · 80 % · slettet siden');
    await row.click();
    const dialog = page.getByRole('dialog', { name: 'Kæledyr · december 2026' });
    await expect(dialog.locator('.expense-item')).toHaveCount(1);
    await expect(dialog.getByRole('button', { name: '+ Tilføj udgift' })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Færdig' }).click();
    await expect(page.locator('#monthsCategory option', { hasText: 'Kæledyr (slettet)' })).toHaveCount(1);
});

test('budget: en fast udgift, der rettes fra en tidligere måned og frem, flytter også de måneders budget - med fortryd', async ({ page }) => {
    await budgetInDecember(page, {
        budgetItems: {catTelefoni: [{label: 'Internet', amount: 299, freq: 1, id: 'p-net', fixed: true, fixedFrom: '2026-11'}, {label: 'Mobil', amount: 149, freq: 1}]},
        budgetHistory: [{date: '2026-11-01', budget: {catTelefoni: 448}, at: 1}]
    });
    await reopenBudget(page, '2027-01-05');
    const saved = () => page.evaluate(() => ['2026-11', '2026-12', '2027-01'].map(m => budgetInMonth(loadBudgetHistory(), m).budget.catTelefoni));
    expect(await saved()).toEqual([448, 448, 448]);
    await page.evaluate(() => openCategoryMonthDialog('catTelefoni', '2026-12'));
    const dialog = page.getByRole('dialog', { name: 'Telefoni og internet · december 2026' });
    await dialog.getByRole('button', { name: /^Ret fast udgift: Internet/ }).click();
    const edit = page.getByRole('dialog', { name: 'Internet · december 2026', exact: true });
    await edit.getByLabel('Beløb i december 2026').fill('349');
    await edit.getByRole('radio', { name: /og alle kommende måneder/ }).check();
    await edit.getByRole('button', { name: 'Gem' }).click();
    await expect(dialog.locator('.cat-month-head')).toHaveText('349 kr.af 498 kr.');
    expect(await saved()).toEqual([448, 498, 498]);
    await page.locator('.toast', { hasText: 'Internet er rettet' }).getByRole('button', { name: 'Fortryd' }).click();
    await expect(dialog.locator('.cat-month-head')).toHaveText('299 kr.af 448 kr.');
    expect(await saved()).toEqual([448, 448, 448]);
});

test('synkronisering: budgettet for hver måned flettes, den seneste ændring gælder, og en gammel fil kan stadig hentes', async ({ browser }) => {
    const seed = (page, budget, at) => page.evaluate(([budget, at]) => {
        localStorage.setItem('budgetItems', JSON.stringify({catMad: [{label: 'Mad', amount: budget.at(-1)[1], freq: 1}]}));
        localStorage.setItem('budgetExpenses', JSON.stringify([{id: 'd1', date: '2026-12-10', cat: 'catMad', amount: 100}]));
        localStorage.setItem('budgetHistory', JSON.stringify(budget.map(([date, mad], i) => ({date, budget: {catMad: mad}, at: at + i}))));
    }, [budget, at]);
    const open = async () => {
        const page = await (await browser.newContext()).newPage();
        await page.clock.setFixedTime(new Date('2027-03-10T10:00:00'));
        await page.goto('/index.html');
        return page;
    };
    // Telefonen: december er rettet senest her, og februar findes kun her.
    const phone = await open();
    await seed(phone, [['2026-12-01', 3900], ['2027-02-01', 4500]], 100);
    await phone.reload();
    await openSettings(phone, 'Data og backup');
    const [download] = await Promise.all([phone.waitForEvent('download'), phone.getByRole('button', { name: 'Gem mine data' }).click()]);
    const file = JSON.parse(require('fs').readFileSync(await download.path(), 'utf8'));
    expect(file.budgetHistory.map(h => h.date)).toEqual(['2026-12-01', '2027-02-01']);

    // Computeren har en ældre december og sin egen januar.
    const pc = await open();
    await seed(pc, [['2026-12-01', 3800], ['2027-01-01', 4000]], 50);
    await pc.reload();
    await pc.locator('#settingsBtn').click();
    const load = async data => {
        await pc.locator('#allDataUpload').setInputFiles({name: 'data.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data))});
        return pc.getByRole('dialog', { name: 'Hent data fra fil' });
    };
    const mad = () => pc.evaluate(() => loadBudgetHistory().map(h => [h.date, h.budget.catMad]));
    const dialog = await load(file);
    await expect(dialog.locator('.sync-row', { hasText: 'Budgettet måned for måned' })).toContainText('Budgettet fra december 2026, februar 2027 hentes fra filen.');
    await dialog.getByLabel('Brug – Budgetposter').selectOption('incoming');
    await dialog.getByRole('button', { name: 'Hent og flet' }).click();
    await expect(pc.locator('.toast')).toContainText('hentet og flettet');
    expect(await mad()).toEqual([['2026-12-01', 3900], ['2027-01-01', 4000], ['2027-02-01', 4500]]);

    // En backupfil fra før budgettet blev gemt pr. måned: de gemte måneder står, og det gamle budget gælder fra nu.
    const old = {...file, exportedAt: file.exportedAt + 1000, budgetItems: {catMad: [{label: 'Mad', amount: 3000, freq: 1}]}};
    delete old.budgetHistory;
    await pc.locator('#settingsBtn').click();
    const again = await load(old);
    await expect(again).not.toContainText('Budgettet måned for måned');
    await again.getByLabel('Brug – Budgetposter').selectOption('incoming');
    await again.getByRole('button', { name: 'Hent og flet' }).click();
    await pc.waitForFunction(() => typeof loadBudgetHistory === 'function' && loadBudgetHistory().length === 4);   // siden genindlæses
    expect(await mad()).toEqual([['2026-12-01', 3900], ['2027-01-01', 4000], ['2027-02-01', 4500], ['2027-03-01', 3000]]);
});

test('månedsstatus gemmer i begge trackere og advarer, før en dato overskrives', async ({ page }) => {
    await page.goto('/index.html');
    await page.getByRole('button', { name: '+ Månedsstatus' }).click();
    let dialog = page.getByRole('dialog', { name: 'Månedsstatus' });
    await dialog.getByLabel('Dato').fill('2026-08-31');
    await dialog.getByLabel('Bank- og opsparingskonti', { exact: true }).fill('50000');
    await dialog.getByLabel('Værdi af aktier', { exact: true }).fill('100000');
    await dialog.getByRole('button', { name: 'Gem i begge' }).click();
    await expect(dialog).toBeHidden();

    const saved = await page.evaluate(() => ({
        nw: JSON.parse(localStorage.getItem('netWorthHistory')),
        pt: JSON.parse(localStorage.getItem('portfolioHistory'))
    }));
    expect(saved.nw).toHaveLength(1);
    expect(saved.nw[0]).toMatchObject({date: '2026-08-31', netCatKontanter: 50000, netCatAktier: 100000});
    expect(saved.pt[0]).toMatchObject({date: '2026-08-31', stockValue: 100000, portfolioValue: 100000});

    await page.getByRole('button', { name: '+ Månedsstatus' }).click();
    dialog = page.getByRole('dialog', { name: 'Månedsstatus' });
    await dialog.getByLabel('Dato').fill('2026-08-31');
    await expect(dialog.locator('.existing-note')).toContainText('allerede gemt data');
    await dialog.getByLabel('Værdi af aktier', { exact: true }).fill('120000');
    await dialog.getByRole('button', { name: 'Gem i begge' }).click();

    const warning = page.getByRole('dialog', { name: 'Overskriv eksisterende data?' });
    await expect(warning).toContainText('100.000 kr.');
    await expect(warning).toContainText('120.000 kr.');
    await warning.getByRole('button', { name: 'Annullér' }).click();
    const unchanged = await page.evaluate(() => JSON.parse(localStorage.getItem('portfolioHistory'))[0].stockValue);
    expect(unchanged).toBe(100000);
});

test('et delt link genskaber beregningen', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/index.html');
    await page.getByRole('button', { name: 'Bolig & lån' }).click();
    await page.getByRole('button', { name: 'Køb eller leje?', exact: true }).click();
    await page.getByLabel('Boligpris (kr.)', { exact: true }).fill('4500000');
    await page.getByLabel('Husleje pr. måned (kr.)', { exact: true }).fill('16000');
    const expected = await page.locator('#brWinnerSub').textContent();
    await page.locator('#housing2').getByRole('button', { name: 'Del beregning' }).click();
    const url = await page.evaluate(() => navigator.clipboard.readText());
    expect(url).toContain('#v=housing2');

    const fresh = await context.newPage();
    await fresh.goto(url);
    await expect(fresh.locator('#brPrice')).toHaveValue('4500000');
    await expect(fresh.locator('#brWinnerSub')).toHaveText(expected);
    expect(await fresh.evaluate(() => location.hash)).toBe('');
});

test('hjælp åbner med årets satser og kilder, og Esc lukker', async ({ page }) => {
    await page.goto('/index.html');
    await page.getByRole('button', { name: 'Hjælp og spørgsmål' }).click();
    const dialog = page.getByRole('dialog', { name: 'Hjælp og spørgsmål' });
    await dialog.getByText('Hvorfor beskattes en aktiesparekonto hvert år?').click();
    // Årets loft: 174.200 kr. i 2026, 179.300 kr. fra 2027 (se også testen om nytår nedenfor).
    await expect(dialog).toContainText(await page.evaluate(() => DK.format(ASK_DEPOSIT_LIMIT) + ' kr.'));
    await expect(dialog.locator('a[href^="https://skat.dk"]')).toHaveCount(5);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
});

test('satserne skifter selv til 2027 ved nytår: Lær, værktøjerne og Skattegrænse følger med uden ny udgivelse', async ({ page }) => {
    const errors = collectErrors(page);
    // Nytårsaften kl. 23.59 med årets tal i Skattegrænse.
    await page.clock.install({ time: new Date('2026-12-31T23:59:00') });
    await page.goto('/index.html');
    await page.evaluate(() => {
        localStorage.setItem('hasSeenIntroBanner', 'true');
        localStorage.setItem('taxTracker', JSON.stringify({married: false, years: {2026: {realizedGains: 60000, dividends: 4000}}}));
    });
    await page.reload();

    const accounts = page.locator('#guideAccounts');
    const disclaimer = page.locator('#learn1 .guide-disclaimer');
    const pensionRules = page.locator('#tool5 .panel', { hasText: 'Regler og antagelser' });
    const askHint = page.locator('#tool1 .limit-hint', { hasText: 'ASK-grænsen' });
    const tracker = page.locator('#tool7');

    // 2026: Lær › Tips & viden, Pension, ASK vs. aktiedepot og Skattegrænse.
    await page.evaluate(() => showLearnTool(1));
    await accounts.locator('summary').click();
    await expect(accounts).toContainText('Højst 174.200 kr. i indskud');
    await expect(accounts).toContainText('Loft på 68.700 kr. om året');
    await expect(disclaimer).toContainText('Tal og regler er for 2026');
    await expect(pensionRules).toContainText('Loft for indbetalinger 2026: ratepension 68.700 kr.');
    await expect(pensionRules).toContainText('aldersopsparing 9.900 kr. om året, eller 64.200 kr.');
    await expect(askHint).toHaveText('▲ ASK-grænsen er 174.200 kr.');
    await page.evaluate(() => showTool(7));
    await expect(tracker).toContainText('Status for 2026');
    await expect(page.locator('#taxIncomeValue')).toHaveText('64.000 af 79.400 kr.');

    // Appen står åben hen over midnat. Når telefonen vækker den, tilbyder den at genindlæse.
    await page.clock.runFor('02:00');
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    const toast = page.locator('.toast', { hasText: 'Det er et nyt år' });
    await expect(toast).toContainText('Genindlæs for at få satserne for 2027.');
    await expect(page.locator('#taxIncomeValue')).toHaveText('64.000 af 79.400 kr.');   // først efter genindlæsning
    await Promise.all([page.waitForEvent('load'), toast.getByRole('button', { name: 'Genindlæs' }).click()]);

    // Nytårsdag: 2027-tallene overalt.
    expect(await page.evaluate(() => [TAX_YEAR, new Date().getFullYear()])).toEqual([2027, 2027]);
    await page.evaluate(() => showLearnTool(1));
    await accounts.locator('summary').click();
    await expect(accounts).toContainText('Højst 179.300 kr. i indskud');
    await expect(accounts).toContainText('Loft på 70.700 kr. om året');
    await expect(disclaimer).toContainText('Tal og regler er for 2027');
    await expect(pensionRules).toContainText('Loft for indbetalinger 2027: ratepension 70.700 kr.');
    await expect(pensionRules).toContainText('aldersopsparing 10.200 kr. om året, eller 66.000 kr.');
    await expect(askHint).toHaveText('▲ ASK-grænsen er 179.300 kr.');

    // Skattegrænse starter et nyt, tomt år med den nye grænse; 2026-tallene bliver liggende.
    await page.evaluate(() => showTool(7));
    await expect(tracker).toContainText('Status for 2027');
    await expect(page.locator('#taxRealizedGains')).toHaveValue('');
    await expect(page.locator('#taxIncomeValue')).toHaveText('0 af 89.600 kr.');
    await page.locator('#taxRealizedGains').fill('10000');
    await expect(page.locator('#taxIncomeValue')).toHaveText('10.000 af 89.600 kr.');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('taxTracker')).years);
    expect(saved).toEqual({2026: {realizedGains: 60000, dividends: 4000}, 2027: {realizedGains: 10000}});
    expect(errors).toEqual([]);
});

test('formue: mål oprettes i en dialog, og hele alderstabellen fremhæver din alder', async ({ page }) => {
    await page.goto('/index.html');
    await page.getByRole('button', { name: 'Formue', exact: true }).click();
    await page.getByLabel('Aktier & værdipapirer', { exact: true }).fill('300000');

    await page.getByRole('button', { name: '+ Nyt mål' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nyt mål' });
    await dialog.getByRole('button', { name: 'Opret mål' }).click();
    await expect(dialog.locator('.field-error')).toHaveText('Giv målet et navn.');
    await dialog.getByLabel('Navn').fill('Første million');
    await dialog.getByLabel('Hvad vil du måle?').selectOption('netCatAktier');
    await dialog.getByLabel('Mål (kr.)').fill('1000000');
    await dialog.getByRole('button', { name: 'Opret mål' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('.goal-row')).toContainText('300.000 / 1.000.000 kr.');
    await expect(page.locator('.goal-facts')).toContainText('30 %');

    await page.getByLabel('Din alder', { exact: true }).fill('27');
    await page.getByRole('button', { name: 'Se hele tabellen' }).click();
    const table = page.getByRole('dialog', { name: 'Formue efter alder' });
    await expect(table.locator('tbody tr')).toHaveCount(73);
    await expect(table.locator('tr.is-highlight td').first()).toHaveText('27 år');
    await expect(table.locator('tr.is-highlight')).toBeInViewport();
});

test('formue: sammensætningen viser kategorierne med et beløb for datoen, man peger på', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => localStorage.setItem('netWorthHistory', JSON.stringify([
        {date:'2026-07-31', value:500000, liquid:300000, netCatKontanter:100000, netCatAktier:200000, netCatPension:200000, netCatFrivaerdi:0, netCatAndet:0, debt:0},
        {date:'2026-08-31', value:520000, liquid:320000, netCatKontanter:110000, netCatAktier:210000, netCatPension:230000, netCatFrivaerdi:0, netCatAndet:0, debt:30000}
    ])));
    await page.reload();
    await page.getByRole('button', { name: 'Formue', exact: true }).click();
    const canvas = page.locator('#netWorthCompositionChart');
    await canvas.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    const box = await canvas.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.move(box.x + box.width - 20, box.y + box.height / 2, { steps: 5 });
    await page.waitForTimeout(300);
    const tip = await page.evaluate(() => {
        const t = netWorthCompositionChart.tooltip;
        return {opacity: t.opacity, lines: t.body.map(b => b.lines.join('')), footer: t.footer};
    });
    expect(tip.opacity).toBeGreaterThan(0);
    // Friværdi og Andet er 0 kr. og udelades; gæld står til sidst.
    expect(tip.lines).toEqual(['Pension: 230.000 kr. (42 %)', 'Aktier: 210.000 kr. (38 %)', 'Kontanter: 110.000 kr. (20 %)', 'Gæld: −30.000 kr.']);
    expect(tip.footer).toEqual(['Nettoformue: 520.000 kr.']);
});

test('"?" ved et felt viser en forklaring, og værktøjets beskrivelse kan foldes ud', async ({ page }) => {
    await page.goto('/index.html');
    await page.getByRole('button', { name: 'Investering', exact: true }).click();
    await page.getByRole('button', { name: 'ASK vs. Aktiedepot', exact: true }).click();
    const tip = page.getByRole('button', { name: 'Hvad betyder Forventet årligt afkast?' }).first();
    const pop = page.locator('#' + await tip.getAttribute('aria-controls'));
    await expect(pop).toBeHidden();
    await tip.click();
    await expect(pop).toBeVisible();
    await expect(tip).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(pop).toBeHidden();
    await tip.click();
    await page.mouse.click(5, 5);
    await expect(pop).toBeHidden();

    // Dobbelt fradrag flytter med mellem værktøj 1 og 2 og skjules i de andre.
    const dd = page.locator('#doubleDeduction');
    await page.evaluate(() => showTool(2));
    await expect(dd).toBeVisible();
    await expect(page.locator('#tool2 #doubleDeduction')).toHaveCount(1);
    await page.evaluate(() => showTool(3));
    await expect(dd).toBeHidden();

    const about = page.locator('#tool3 .tool-about');
    await expect(about.locator('.tool-intro')).toBeHidden();
    await about.getByText('Hvad gør dette værktøj?').click();
    await expect(about.locator('.tool-intro')).toBeVisible();
});

test('man kan regne i et talfelt, og pil op/ned tæller i feltets step', async ({ page }) => {
    await page.goto('/index.html');
    await page.getByRole('button', { name: 'Formue', exact: true }).click();
    const field = page.getByLabel('Aktier & værdipapirer', { exact: true });
    await field.fill('');
    const before = await page.evaluate(() => computeLiveNetWorth());
    await field.pressSequentially('12.500 + 3.200*2');
    await expect(page.locator('#netCatAktier + .calc-hint')).toHaveText('= 18.900');
    await field.press('Enter');
    await expect(field).toHaveValue('18900');
    await expect(page.locator('.calc-hint')).toHaveCount(0);
    expect(await page.evaluate(() => computeLiveNetWorth())).toBe(before + 18900);

    await field.fill('2,5 +');
    await field.press('Tab');
    await expect(field).toHaveValue('2,5 +');
    await expect(page.locator('#netCatAktier ~ .range-hint')).toContainText('Kunne ikke regne det ud');

    const amount = page.locator('#startCashNumber');
    await page.evaluate(() => { showSection('tools'); showTool(1); });
    await amount.fill('950');
    await amount.press('ArrowUp');
    await expect(amount).toHaveValue('1000');   // step 1.000: op til næste hele tusind
    await amount.press('ArrowUp');
    await expect(amount).toHaveValue('2000');
    await amount.press('ArrowDown');
    await amount.press('ArrowDown');
    await amount.press('ArrowDown');
    await expect(amount).toHaveValue('0');      // stopper ved min
    await expect(page.locator('#startCash')).toHaveValue('1000');   // skyderen følger med (dens min er 1.000)
});

test('budgettet kan downloades som CSV til fx en rådgiver', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        localStorage.setItem('budgetItems', JSON.stringify({catBolig: [{label:'Husleje', amount:9000, freq:1}], catOpsparing: [{label:'Aktier', amount:3000, freq:1}]}));
        localStorage.setItem('budgetData', JSON.stringify({budgetTotalInput: '15000'}));
    });
    await page.reload();
    await page.getByRole('button', { name: 'Budget', exact: true }).click();
    const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Download budget' }).click()
    ]);
    expect(download.suggestedFilename()).toMatch(/^budget-\d{4}-\d{2}-\d{2}\.csv$/);
    const text = require('fs').readFileSync(await download.path(), 'utf8');
    expect(text.startsWith('﻿"Gruppe";"Kategori";"Post"')).toBe(true);
    expect(text).toContain('"Behov";"Bolig";"Husleje";"9000";"pr. måned";"9000";"108000"');
    expect(text).toContain('"Penge tilbage";"";"";"";"";"3000";"36000"');
});

test('feedback: knappen er skjult uden adresse, og en besked sendes med værktøjets navn', async ({ page }) => {
    await page.goto('/index.html');
    await expect(page.locator('#feedbackBtn')).toBeVisible();
    await page.evaluate(() => { FEEDBACK.endpoint = ''; updateFeedbackButton(); });
    await expect(page.locator('#feedbackBtn')).toBeHidden();

    await page.route('https://formspree.io/f/xppwljwj', route => route.abort());
    let sent = null;
    await page.route('https://formspree.io/f/test', route => {
        sent = route.request().postDataJSON();
        route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
    });
    await page.evaluate(() => { FEEDBACK.endpoint = 'https://formspree.io/f/test'; updateFeedbackButton(); });
    await page.getByRole('button', { name: 'Bolig & lån' }).click();
    await page.getByRole('button', { name: 'Hvor meget kan jeg låne?', exact: true }).click();
    await page.getByRole('button', { name: 'Giv feedback' }).click();
    const dialog = page.getByRole('dialog', { name: 'Giv feedback' });
    await dialog.getByText('Sådan behandles din besked').click();
    await expect(dialog.locator('.privacy-note')).toContainText('slettes senest 12 måneder');
    await dialog.getByRole('button', { name: 'Send' }).click();
    await expect(dialog.locator('.field-error')).toHaveText('Skriv lidt om, hvad du tænker.');
    await dialog.getByLabel('Hvad handler det om?').selectOption('Fejl');
    await dialog.getByLabel('Din besked').fill('Grafen blinker, når jeg skifter fane.');
    await dialog.getByRole('button', { name: 'Send' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('.toast')).toContainText('Tak for din feedback');
    expect(sent).toMatchObject({ Type: 'Fejl', Besked: 'Grafen blinker, når jeg skifter fane.', _subject: 'Feedback: Fejl' });
    expect(sent['Værktøj']).toMatch(/^Bolig & lån \/ /);
    expect(sent.email).toBeUndefined();

    // Fejler afsendelsen, bliver dialogen og teksten stående.
    await page.route('https://formspree.io/f/test', route => route.fulfill({ status: 500, body: '' }));
    await page.getByRole('button', { name: 'Giv feedback' }).click();
    await dialog.getByLabel('Din besked').fill('Anden besked');
    await dialog.getByRole('button', { name: 'Send' }).click();
    await expect(dialog.locator('.field-error')).toContainText('kunne ikke sendes');
    await expect(dialog.getByLabel('Din besked')).toHaveValue('Anden besked');
    await expect(dialog.getByRole('button', { name: 'Send' })).toBeEnabled();
});

test('gældsafvikling forklarer forskellen på lavine og snebold, og etiketterne kan læses', async ({ page }) => {
    await page.goto('/index.html');
    await page.getByRole('button', { name: 'Bolig & lån' }).click();
    await page.evaluate(() => showHousingTool(3));
    await expect(page.locator('#debtCompare')).toContainText('Lavine sparer dig');
    await expect(page.locator('#debtCompare')).toContainText('9.540 kr. i rente');
    await expect(page.locator('#debtCompare')).toContainText('Afbetaling (mobil) er betalt ud efter 3 mdr.');

    // "Rente betalt" viser den akkumulerede rente, hvor forskellen er tydelig.
    await page.getByRole('button', { name: 'Rente betalt' }).click();
    await expect(page.getByRole('button', { name: 'Rente betalt' })).toHaveAttribute('aria-pressed', 'true');
    const lastInterest = await page.evaluate(() => debtChart.data.datasets.map(d => Math.round(d.data.at(-1))));
    expect(lastInterest[1] - lastInterest[0]).toBeGreaterThan(9000);
    await page.getByRole('button', { name: 'Gæld tilbage' }).click();
    const clipped = await page.locator('.debt-field-label').evaluateAll(ls => ls.filter(l => l.scrollWidth > l.clientWidth + 1).length);
    expect(clipped).toBe(0);

    // Samme rækkefølge: siden siger, at de er ens.
    await page.evaluate(() => {
        localStorage.setItem('debtPayoffData', JSON.stringify({extra: 1000, debts: [
            {name:'Kreditkort', balance:15000, rate:22, minPayment:500}, {name:'Billån', balance:60000, rate:6.5, minPayment:1500}]}));
        renderDebtRows(); updateDebtPayoff();
    });
    await expect(page.locator('#debtCompare')).toContainText('præcis det samme');
});

test('budget: 50/30/20 viser både andel og beløb pr. måned', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => localStorage.setItem('budgetItems', JSON.stringify({catBolig:[{label:'Husleje', amount:9000}], catOpsparing:[{label:'Aktier', amount:3000}]})));
    await page.reload();
    await page.getByRole('button', { name: 'Budget', exact: true }).click();
    await expect(page.locator('#ruleBehov')).toHaveText('75%');
    await expect(page.locator('#ruleBehovSum')).toHaveText('9.000 kr. pr. måned');
    await expect(page.locator('#ruleOpsparingSum')).toHaveText('3.000 kr. pr. måned');
    await expect(page.locator('#ruleBehov')).toHaveCSS('color', await page.evaluate(() => {
        const probe = document.createElement('span'); probe.style.color = getComputedStyle(document.documentElement).getPropertyValue('--cross');
        document.body.append(probe); const c = getComputedStyle(probe).color; probe.remove(); return c;
    }));
});

test('formue: tomme felter viser det seneste datapunkt overalt, og tallene kan hentes ind', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        localStorage.setItem('netWorthHistory', JSON.stringify([
            {date:'2026-08-31', value:520000, liquid:320000, netCatKontanter:110000, netCatAktier:210000, netCatPension:230000, netCatFrivaerdi:0, netCatAndet:0, debt:30000}]));
        localStorage.setItem('netWorthGoals', JSON.stringify([{id:'g1', name:'Aktiemål', metric:'netCatAktier', target:420000, deadline:null}]));
        localStorage.setItem('budgetItems', JSON.stringify({catBolig:[{label:'Husleje', amount:11000}]}));
    });
    await page.reload();
    await page.getByRole('button', { name: 'Formue', exact: true }).click();
    const note = page.locator('#netWorthSourceNote');
    await expect(note).toContainText('seneste status (31. aug. 2026)');
    await expect(page.locator('#netWorthTotal')).toHaveText('520.000 kr.');
    await expect(page.locator('#netLiquidTotal')).toHaveText('320.000 kr.');
    await expect(page.locator('#bufferMonths')).toHaveText('10,0 måneder');
    await expect(page.locator('#bufferText')).toHaveText('Kontanter: 110.000 kr.Udgifter: 11.000 kr./md.Solid buffer');
    await expect(page.locator('.goal-facts')).toContainText('50 %');
    await expect(page.locator('#wealthCompareSub')).toContainText('520.000 kr. før');

    await note.getByRole('button', { name: 'Hent dem ind i felterne' }).click();
    await expect(page.getByLabel('Aktier & værdipapirer', { exact: true })).toHaveValue('210000');
    await expect(note).toBeHidden();
    await expect(page.locator('#netWorthTotal')).toHaveText('520.000 kr.');

    await page.getByLabel('Aktier & værdipapirer', { exact: true }).fill('250000');
    await expect(page.locator('#netWorthTotal')).toHaveText('560.000 kr.');
});

test('afkrydsningsfelter: teksten holder sammen, og "?" bliver i panelet', async ({ page }) => {
    await page.goto('/index.html');
    for(const n of [1, 2]){
        await page.evaluate(n => showTool(n), n);
        const bad = await page.evaluate(() => [...document.querySelectorAll('.toggle-wrap')].filter(w => w.offsetParent).map(w => {
            const label = w.querySelector('.toggle-row');
            const btn = w.querySelector('.help-tip').getBoundingClientRect();
            const panel = w.closest('.panel').getBoundingClientRect();
            const kids = [...label.children].map(c => c.tagName + '.' + c.className);
            return {id: w.id || label.textContent.trim().slice(0, 25), outside: btn.right > panel.right - 4, kids};
        }).filter(r => r.outside || r.kids.length !== 2));
        expect(bad, `værktøj ${n}`).toEqual([]);
    }
});

test('app: manifest og ikoner findes, og siden virker offline efter første besøg', async ({ page, context }) => {
    await page.goto('/index.html');
    const manifest = await page.evaluate(async () => (await fetch(document.querySelector('link[rel=manifest]').href)).json());
    expect(manifest.display).toBe('standalone');
    for(const icon of manifest.icons){
        expect((await page.request.get('/' + icon.src)).status(), icon.src).toBe(200);
    }
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('h1')).toBeVisible();
    await page.getByRole('button', { name: 'Formue', exact: true }).click();
    await page.getByLabel('Aktier & værdipapirer', { exact: true }).fill('1000 + 500');
    await page.getByLabel('Aktier & værdipapirer', { exact: true }).press('Enter');
    await expect(page.locator('#netWorthTotal')).toHaveText('1.500 kr.');   // scripts kører offline
    expect(await page.evaluate(() => typeof Chart)).toBe('function');       // også Chart.js (fra vendor/)
    await context.setOffline(false);
});

test('FIRE: "Hent mine tal" henter likvid formue og budgettet, med fortryd', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => showTool(3));
    await expect(page.getByRole('button', { name: 'Hent mine tal' })).toBeHidden();

    await page.evaluate(() => {
        localStorage.setItem('netWorthData', JSON.stringify({netCatKontanter:'50000', netCatAktier:'250000', netCatPension:'400000', netCatFrivaerdi:'0', netCatAndet:'0', netDebt:'0'}));
        localStorage.setItem('budgetItems', JSON.stringify({catBolig:[{label:'Husleje', amount:10000}], catMad:[{label:'Mad', amount:4000}], catOpsparing:[{label:'Aktier', amount:6000}]}));
    });
    await page.reload();
    await page.evaluate(() => showTool(3));
    await page.getByRole('button', { name: 'Hent mine tal' }).click();
    const dialog = page.getByRole('dialog', { name: 'Hent mine tal' });
    await expect(dialog.locator('.import-total')).toContainText('300.000 kr.');     // kontanter + aktier, uden pension
    await dialog.getByText('Pension', { exact: true }).click();
    await expect(dialog.locator('.import-total')).toContainText('700.000 kr.');
    await dialog.getByText('Pension', { exact: true }).click();
    await dialog.getByRole('button', { name: 'Brug tallene' }).click();
    await expect(page.locator('#startCash3Number')).toHaveValue('300000');
    await expect(page.locator('#expenses3Number')).toHaveValue('168000');
    await expect(page.locator('#monthlyAmount3Number')).toHaveValue('6000');
    await page.locator('.toast').getByRole('button', { name: 'Fortryd' }).click();
    await expect(page.locator('#startCash3Number')).toHaveValue('100000');
});

test('påmindelse om månedsstatus: vises ved månedsskiftet og åbner skemaet på månedens sidste dag', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-10-03T12:00:00'));
    await page.goto('/index.html');
    await expect(page.locator('#monthlyReminderBanner')).toBeHidden();     // ny bruger: ingen påmindelse
    await page.evaluate(() => localStorage.setItem('netWorthHistory', JSON.stringify([{date:'2026-08-31', value:1000, liquid:1000, netCatKontanter:1000, netCatAktier:0, netCatPension:0, netCatFrivaerdi:0, netCatAndet:0, debt:0}])));
    await page.reload();
    const banner = page.locator('#monthlyReminderBanner');
    await expect(banner).toContainText('september');
    await banner.getByRole('button', { name: 'Åbn månedsstatus' }).click();
    const dialog = page.getByRole('dialog', { name: 'Månedsstatus' });
    await expect(dialog.getByLabel('Dato')).toHaveValue('2026-09-30');
    await dialog.getByRole('button', { name: 'Gem i begge' }).click();
    await expect(dialog).toBeHidden();
    await expect(banner).toBeHidden();

    // "Ikke nu" skjuler den resten af dagen, men den står stadig under Næste skridt ...
    await page.evaluate(() => localStorage.setItem('netWorthHistory', JSON.stringify([{date:'2026-08-31', value:1000, liquid:1000, netCatKontanter:1000, netCatAktier:0, netCatPension:0, netCatFrivaerdi:0, netCatAndet:0, debt:0}])));
    await page.evaluate(() => localStorage.removeItem('portfolioHistory'));
    await page.reload();
    await banner.getByRole('button', { name: 'Ikke nu' }).click();
    await expect(banner).toBeHidden();
    await page.reload();
    await expect(banner).toBeHidden();
    await expect(page.locator('#ovNext')).toContainText('Gem dine tal for september.');
    // ... og kommer igen næste dag.
    await page.clock.setFixedTime(new Date('2026-10-04T12:00:00'));
    await page.reload();
    await expect(banner).toBeVisible();
});

test('udskriv overblik: rapporten har formue, budget, lån og mål og er det eneste, der udskrives', async ({ page }) => {
    await page.addInitScript(() => { window.print = () => { window.__printed = true; }; });
    await page.goto('/index.html');
    await page.evaluate(() => {
        localStorage.setItem('netWorthData', JSON.stringify({netCatKontanter:'50000', netCatAktier:'250000', netCatPension:'0', netCatFrivaerdi:'0', netCatAndet:'0', netDebt:'20000'}));
        localStorage.setItem('budgetItems', JSON.stringify({catBolig:[{label:'Husleje', amount:9000}], catOpsparing:[{label:'Aktier', amount:3000}]}));
        localStorage.setItem('debtPayoffData', JSON.stringify({extra: 500, debts:[{name:'Billån', balance:20000, rate:6, minPayment:1000}]}));
        localStorage.setItem('netWorthGoals', JSON.stringify([{id:'g1', name:'Første million', metric:'value', target:1000000, deadline:null}]));
    });
    await page.reload();
    // Udskriv overblik ligger kun i indstillingerne.
    await openSettings(page, 'Data og backup');
    await page.getByRole('dialog', { name: 'Indstillinger' }).getByRole('button', { name: 'Udskriv overblik (PDF)' }).click();
    expect(await page.evaluate(() => window.__printed)).toBe(true);
    const report = page.locator('#printReport');
    await expect(report.locator('h2')).toHaveText(['Formue', 'Budget', 'Lån', 'Mål']);
    await expect(report).toContainText('Nettoformue');
    await expect(report).toContainText('280.000 kr.');
    await expect(report).toContainText('Første million');

    await page.emulateMedia({ media: 'print' });
    await expect(report).toBeVisible();
    await expect(page.locator('.sidebar')).toBeHidden();
});

test('ETF: opslag på positivlisten, en ISIN der ikke er på listen, og danske udbyttebetalende fonde', async ({ page }) => {
    await page.goto('/index.html');
    await page.getByRole('button', { name: 'Tips & viden' }).click();
    await page.locator('#learn1 summary', { hasText: 'Skat og positivlisten' }).click();
    const search = page.getByLabel('Søg på ISIN eller navn', { exact: true });
    await search.fill('ie00b4l5y983');
    const results = page.locator('#etfResults');
    await expect(results.locator('.etf-hit')).toHaveCount(1);
    await expect(results).toContainText('iShares Core MSCI World UCITS ETF');
    await expect(results).toContainText('På positivlisten 2026');

    await search.fill('IE00BK5BQT80');
    await expect(results).toContainText('står ikke på listen for 2026');
    await expect(results).toContainText('kapitalindkomst');

    await search.fill('ishares msci world');
    await expect(results.locator('.etf-hit').first()).toBeVisible();

    // Danske udbyttebetalende fonde forklares altid.
    await expect(page.locator('.etf-dk-note')).toContainText('realisationsprincippet');
    await search.fill('DK0060189041');
    await expect(results).toContainText('helt normalt, at den ikke står på listen');
});

test('historik: "Ret" retter et datapunkt, advarer ved en optaget dato og kan fortrydes', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => localStorage.setItem('netWorthHistory', JSON.stringify([
        {date:'2026-07-31', value:300000, liquid:300000, netCatKontanter:100000, netCatAktier:200000, netCatPension:0, netCatFrivaerdi:0, netCatAndet:0, debt:0},
        {date:'2026-08-31', value:320000, liquid:320000, netCatKontanter:100000, netCatAktier:220000, netCatPension:0, netCatFrivaerdi:0, netCatAndet:0, debt:0}
    ])));
    await page.reload();
    await page.getByRole('button', { name: 'Formue', exact: true }).click();
    await page.getByRole('button', { name: 'Ret datapunktet for 31. aug. 2026' }).click();
    let dialog = page.getByRole('dialog', { name: 'Ret formue for 31. aug. 2026' });
    await dialog.getByLabel('Aktier & værdipapirer (kr.)').fill('220000 + 5000');
    await dialog.getByLabel('Aktier & værdipapirer (kr.)').press('Enter');
    await expect(dialog).toBeHidden();
    const read = () => page.evaluate(() => JSON.parse(localStorage.getItem('netWorthHistory')));
    expect((await read())[1]).toMatchObject({date:'2026-08-31', netCatAktier:225000, value:325000});

    await page.locator('.toast').getByRole('button', { name: 'Fortryd' }).click();
    expect((await read())[1].netCatAktier).toBe(220000);

    // Flyttes datoen til en dato med data, vises ændringerne først.
    await page.getByRole('button', { name: 'Ret datapunktet for 31. aug. 2026' }).click();
    dialog = page.getByRole('dialog', { name: 'Ret formue for 31. aug. 2026' });
    await dialog.getByLabel('Dato').fill('2026-07-31');
    await dialog.getByRole('button', { name: 'Gem ændringer' }).click();
    const warning = page.getByRole('dialog', { name: 'Overskriv eksisterende data?' });
    await expect(warning).toContainText('200.000 kr.');
    await warning.getByRole('button', { name: 'Erstat data' }).click();
    const after = await read();
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({date:'2026-07-31', netCatAktier:220000});
});

test('alderen i "Hvor rig er jeg?" huskes, og info-dialoger har kun ét luk-kryds', async ({ page }) => {
    await page.goto('/index.html');
    await page.getByRole('button', { name: 'Formue', exact: true }).click();
    await page.getByLabel('Din alder', { exact: true }).fill('41');
    await page.reload();
    await page.getByRole('button', { name: 'Formue', exact: true }).click();
    await expect(page.getByLabel('Din alder', { exact: true })).toHaveValue('41');

    await page.getByRole('button', { name: 'Se hele tabellen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Formue efter alder' });
    await expect(dialog.locator('.dialog-footer')).toHaveCount(0);
    await expect(dialog.locator('tr.is-highlight td').first()).toHaveText('41 år');
    await expect(dialog.getByRole('link', { name: 'Se kilden hos CEPOS' })).toBeInViewport();
    await dialog.getByRole('button', { name: 'Luk' }).click();
    await expect(dialog).toBeHidden();
});

test('synkronisering: en fil fra en anden enhed flettes i stedet for at overskrive, og kan fortrydes', async ({ browser }) => {
    // Enhed A: gemmer sine data.
    const a = await (await browser.newContext()).newPage();
    await a.goto('/index.html');
    await a.evaluate(() => {
        const nw = (date, value) => ({date, value, liquid:value, netCatKontanter:value, netCatAktier:0, netCatPension:0, netCatFrivaerdi:0, netCatAndet:0, debt:0});
        localStorage.setItem('netWorthHistory', JSON.stringify([nw('2026-07-31', 100), nw('2026-08-31', 200)]));
        localStorage.setItem('budgetItems', JSON.stringify({catBolig:[{label:'Husleje', amount:9500}]}));
    });
    await a.reload();
    await openSettings(a, 'Data og backup');
    const [download] = await Promise.all([a.waitForEvent('download'), a.getByRole('button', { name: 'Gem mine data' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^okonomi-data-\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
    const filePath = await download.path();
    const file = JSON.parse(require('fs').readFileSync(filePath, 'utf8'));
    expect(file.format).toBe('okonomivaerktoejer');
    expect(file.times.budgetItems).toBeGreaterThan(0);

    // Enhed B: har sin egen historik, et ældre budget og mål, der ikke findes på A.
    const b = await (await browser.newContext()).newPage();
    await b.goto('/index.html');
    await b.evaluate(() => {
        const nw = (date, value) => ({date, value, liquid:value, netCatKontanter:value, netCatAktier:0, netCatPension:0, netCatFrivaerdi:0, netCatAndet:0, debt:0});
        localStorage.setItem('netWorthHistory', JSON.stringify([nw('2026-06-30', 50), nw('2026-08-31', 210)]));
        localStorage.setItem('budgetItems', JSON.stringify({catBolig:[{label:'Husleje', amount:9000}]}));
        localStorage.setItem('netWorthGoals', JSON.stringify([{id:'g1', name:'Kun på B', metric:'value', target:1000, deadline:null}]));
        const times = JSON.parse(localStorage.getItem('syncTimes'));
        times.budgetItems = 1;   // B's budget er ældre end A's
        localStorage.setItem('syncTimes', JSON.stringify(times));
    });
    await b.reload();
    await b.locator('#settingsBtn').click();
    await b.locator('#allDataUpload').setInputFiles(filePath);
    const dialog = b.getByRole('dialog', { name: 'Hent data fra fil' });
    await expect(dialog).toContainText('1 ny dato fra filen lægges til');
    await expect(dialog).toContainText('1 dato har forskellige tal (31. aug. 2026)');
    await expect(dialog.getByLabel('Brug – Budgetposter')).toHaveValue('incoming');     // filens er nyest
    await dialog.getByLabel('Ved forskellige tal, brug – Formuehistorik').selectOption('local');
    await dialog.getByRole('button', { name: 'Hent og flet' }).click();

    await expect(b.locator('.toast')).toContainText('hentet og flettet');
    const after = await b.evaluate(() => ({
        history: JSON.parse(localStorage.getItem('netWorthHistory')).map(h => [h.date, h.value]),
        budget: JSON.parse(localStorage.getItem('budgetItems')).catBolig[0].amount,
        goals: JSON.parse(localStorage.getItem('netWorthGoals')).length
    }));
    expect(after).toEqual({history: [['2026-06-30', 50], ['2026-07-31', 100], ['2026-08-31', 210]], budget: 9500, goals: 1});

    await b.locator('.toast').getByRole('button', { name: 'Fortryd' }).click();
    await b.waitForLoadState('load');
    const undone = await b.evaluate(() => JSON.parse(localStorage.getItem('netWorthHistory')).map(h => h.date));
    expect(undone).toEqual(['2026-06-30', '2026-08-31']);
});

test('synkronisering: en ny, tom enhed foreslår filens tal frem for sine egne standardværdier', async ({ browser }) => {
    const a = await (await browser.newContext()).newPage();
    await a.goto('/index.html');
    await a.getByRole('button', { name: 'Formue', exact: true }).click();
    await a.getByLabel('Aktier & værdipapirer', { exact: true }).fill('300000');
    await openSettings(a, 'Data og backup');
    const [download] = await Promise.all([a.waitForEvent('download'), a.getByRole('button', { name: 'Gem mine data' }).click()]);

    const b = await (await browser.newContext()).newPage();
    await b.goto('/index.html');
    await b.locator('#settingsBtn').click();
    await b.locator('#allDataUpload').setInputFiles(await download.path());
    const dialog = b.getByRole('dialog', { name: 'Hent data fra fil' });
    await expect(dialog.getByLabel('Brug – Formue-felterne')).toHaveValue('incoming');
    await dialog.getByRole('button', { name: 'Hent og flet' }).click();
    // Siden genindlæses efter fletningen; beskeden vises først på den nye side.
    await expect(b.locator('.toast')).toContainText('hentet og flettet');
    await b.getByRole('button', { name: 'Formue', exact: true }).click();
    await expect(b.getByLabel('Aktier & værdipapirer', { exact: true })).toHaveValue('300000');
});

test('synkronisering: backuppen tager Oversigtens kort og opstilling, de skjulte værktøjer og skjulte beløb med', async ({ browser }) => {
    const layout = {
        overviewCards: JSON.stringify(['fire', 'netWorth', 'budget', 'growth']),
        overviewLayout: JSON.stringify({hidden: ['split'], order: null}),
        hiddenTools: JSON.stringify(['tabBtn3']),
        hideAmountsOnStart: '1'
    };
    const a = await (await browser.newContext()).newPage();
    await a.goto('/index.html');
    await a.evaluate(layout => {
        localStorage.setItem('budgetItems', JSON.stringify({catBolig:[{label:'Husleje', amount:9500}]}));
        Object.entries(layout).forEach(([key, value]) => localStorage.setItem(key, value));
    }, layout);
    await a.reload();
    await openSettings(a, 'Data og backup');
    const [download] = await Promise.all([a.waitForEvent('download'), a.getByRole('button', { name: 'Gem mine data' }).click()]);
    const filePath = await download.path();
    const file = JSON.parse(require('fs').readFileSync(filePath, 'utf8'));
    expect(file.settings).toMatchObject(layout);

    // En ny, tom enhed henter filen og får samme kort, opstilling og menu.
    const b = await (await browser.newContext()).newPage();
    await b.goto('/index.html');
    await b.locator('#settingsBtn').click();
    await b.locator('#allDataUpload').setInputFiles(filePath);
    await b.getByRole('dialog', { name: 'Hent data fra fil' }).getByRole('button', { name: 'Hent og flet' }).click();
    await expect(b.locator('.toast')).toContainText('hentet og flettet');
    const after = await b.evaluate(keys => Object.fromEntries(keys.map(k => [k, localStorage.getItem(k)])), Object.keys(layout));
    expect(after).toEqual(layout);
    await expect(b.locator('#ovKpis [data-card]').first()).toHaveAttribute('data-card', 'fire');
    await expect(b.locator('#tabBtn3')).toBeHidden();
    await expect(b.locator('html')).toHaveClass(/amounts-hidden/);
});

test('Slet i historikken og på lån spørger først, og Annullér beholder data', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => localStorage.setItem('portfolioHistory', JSON.stringify([
        {date:'2026-08-31', portfolioValue:215000, stockValue:205000, cash:10000, traded:0, deposit:0, dividend:0}])));
    await page.reload();
    await page.evaluate(() => showTool(4));
    await page.getByRole('button', { name: 'Slet datapunktet for 31. aug. 2026' }).click();
    let confirm = page.getByRole('dialog', { name: 'Slet datapunktet?' });
    await expect(confirm).toContainText('215.000 kr.');
    await confirm.getByRole('button', { name: 'Annullér' }).click();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('portfolioHistory')).length)).toBe(1);
    await page.getByRole('button', { name: 'Slet datapunktet for 31. aug. 2026' }).click();
    await page.getByRole('dialog', { name: 'Slet datapunktet?' }).getByRole('button', { name: 'Slet' }).click();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('portfolioHistory')).length)).toBe(0);
    await expect(page.locator('.toast')).toContainText('slettet');

    await page.getByRole('button', { name: 'Bolig & lån' }).click();
    await page.evaluate(() => showHousingTool(3));
    await page.getByRole('button', { name: 'Slet Kreditkort' }).click();
    confirm = page.getByRole('dialog', { name: 'Slet lånet?' });
    await expect(confirm).toContainText('60.000 kr.');
    await confirm.getByRole('button', { name: 'Annullér' }).click();
    await expect(page.locator('.debt-row')).toHaveCount(4);
});

test('ændring pr. datapunkt og bedste perioder - indskud tæller ikke som afkast', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        const nw = (date, value) => ({date, value, liquid:value, netCatKontanter:value, netCatAktier:0, netCatPension:0, netCatFrivaerdi:0, netCatAndet:0, debt:0});
        localStorage.setItem('netWorthHistory', JSON.stringify([nw('2026-06-30', 480000), nw('2026-07-31', 500000), nw('2026-08-31', 540000), nw('2026-09-30', 530000)]));
        localStorage.setItem('portfolioHistory', JSON.stringify([
            {date:'2026-07-31', portfolioValue:200000, stockValue:200000, cash:0, traded:0, deposit:190000, dividend:0},
            {date:'2026-08-31', portfolioValue:230000, stockValue:230000, cash:0, traded:0, deposit:25000, dividend:0},
            {date:'2026-09-30', portfolioValue:240000, stockValue:240000, cash:0, traded:0, deposit:0, dividend:0}]));
    });
    await page.reload();
    await page.getByRole('button', { name: 'Formue', exact: true }).click();
    const nwRows = page.locator('#netWorthHistoryTableBody tr');
    await expect(nwRows.nth(0).locator('.change-cell')).toHaveText('–');
    await expect(nwRows.nth(2).locator('.change-cell')).toHaveText('+40.000 kr.');
    await expect(nwRows.nth(3).locator('.change-cell')).toHaveClass(/is-down/);
    const nwBest = page.locator('#nwBestPeriods li');
    await expect(nwBest).toHaveCount(2);
    await expect(nwBest.first()).toContainText('31. jul. 2026 → 31. aug. 2026');
    await expect(nwBest.first()).toContainText('+40.000 kr.');

    await page.getByRole('button', { name: 'Investering', exact: true }).click();
    await page.evaluate(() => showTool(4));
    const ptRow = page.locator('#ptTableBody tr').nth(1);
    await expect(ptRow.locator('.change-cell').nth(0)).toHaveText('+30.000 kr.');
    await expect(ptRow.locator('.change-cell').nth(1)).toContainText('+5.000 kr.');     // 30.000 − 25.000 indsat
    await expect(page.locator('#ptBestPeriods li').first()).toContainText('+10.000 kr.');  // september: intet indsat

    // CSV: ændringerne kommer med som tal, Ret/Slet-knapperne gør ikke.
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download som CSV' }).first().click()]);
    const csv = require('fs').readFileSync(await download.path(), 'utf8');
    expect(csv.split('\r\n')[0]).toBe('﻿"Dato";"Porteføljeværdi";"Ændring";"Heraf afkast";"Aktieværdi";"Kontant";"Købt/solgt";"Indskud/udb.";"Udbytte"');
    expect(csv).not.toContain('Slet');
});

test('år for år og prognose: tabellerne regner rigtigt, og prognosen står under grafen', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-10-05T12:00:00'));
    await page.goto('/index.html');
    await page.evaluate(() => {
        const nw = (date, value) => ({date, value, liquid:value, netCatKontanter:value, netCatAktier:0, netCatPension:0, netCatFrivaerdi:0, netCatAndet:0, debt:0});
        localStorage.setItem('netWorthHistory', JSON.stringify([nw('2025-09-30', 400000), nw('2025-12-31', 430000), nw('2026-09-30', 520000)]));
        localStorage.setItem('portfolioHistory', JSON.stringify([
            {date:'2025-12-31', portfolioValue:100000, stockValue:100000, cash:0, traded:0, deposit:100000, dividend:0},
            {date:'2026-06-30', portfolioValue:130000, stockValue:130000, cash:0, traded:0, deposit:20000, dividend:0},
            {date:'2026-09-30', portfolioValue:140000, stockValue:140000, cash:0, traded:0, deposit:0, dividend:0}]));
    });
    await page.reload();
    await page.getByRole('button', { name: 'Formue', exact: true }).click();
    const nwYear = page.locator('#nwYearBody tr');
    await expect(nwYear.nth(0)).toContainText('2026 (til nu)');
    await expect(nwYear.nth(0)).toContainText('+90.000 kr.');
    await expect(nwYear.nth(1)).toContainText('2025 (fra 30. sep.)');
    expect(await page.evaluate(() => netWorthHistoryChart.data.datasets[2].data.length)).toBe(25);   // ét punkt pr. måned i 2 år

    await page.getByRole('button', { name: 'Investering', exact: true }).click();
    await page.evaluate(() => showTool(4));
    const ptYear = page.locator('#ptYearBody tr').first();
    await expect(ptYear).toContainText('+20.000 kr.');     // indsat
    await expect(ptYear.locator('.change-cell').first()).toHaveText('+20.000 kr.');   // afkast = 40.000 − 20.000
    await expect(ptYear.locator('.change-cell').last()).toHaveText('+18,2 %');
});

test('prognosen: peger man på den stiplede linje, vises den forventede formue for måneden', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        const nw = (date, value) => ({date, value, liquid:value, netCatKontanter:value, netCatAktier:0, netCatPension:0, netCatFrivaerdi:0, netCatAndet:0, debt:0});
        localStorage.setItem('netWorthHistory', JSON.stringify([nw('2025-09-30', 400000), nw('2026-09-30', 520000)]));
    });
    await page.reload();
    await page.getByRole('button', { name: 'Formue', exact: true }).click();
    await page.locator('#netWorthHistoryChart').scrollIntoViewIfNeeded();
    // Vent, til grafen er færdig med at animere, så punkternes placering ligger fast.
    await page.waitForFunction(() => !netWorthHistoryChart.animating && netWorthHistoryChart.width > 0);
    await page.waitForTimeout(600);
    const hover = async iso => {
        const pos = await page.evaluate(iso => {
            const c = netWorthHistoryChart, r = c.canvas.getBoundingClientRect();
            const point = c.data.datasets[2].data.find(p => p.x === Date.parse(iso + 'T00:00:00'));
            return {x: r.left + c.scales.x.getPixelForValue(point.x), y: r.top + c.scales.y.getPixelForValue(point.y)};
        }, iso);
        await page.mouse.move(pos.x - 30, pos.y);
        await page.mouse.move(pos.x, pos.y, { steps: 4 });
        await page.waitForTimeout(250);
        return page.evaluate(() => ({title: netWorthHistoryChart.tooltip.title, body: netWorthHistoryChart.tooltip.body.map(b => b.lines.join(''))}));
    };
    const ahead = await hover('2027-09-30');
    expect(ahead.title).toEqual(['Omkring sep. 2027']);
    expect(ahead.body).toEqual(['Prognose: ca. 640.000 kr.']);      // 520.000 + 12 × 10.008
    const now = await hover('2026-09-30');
    expect(now.body.some(l => l.startsWith('Prognose'))).toBe(false);   // ikke dobbelt ved seneste datapunkt
    expect(now.body).toContain('Nettoformue: 520.000 kr.');
});

test('Tips & viden: afsnittene kan foldes ud, og nøgletallene står fra let til avanceret', async ({ page }) => {
    await page.goto('/index.html');
    await page.getByRole('button', { name: 'Tips & viden' }).click();
    const sections = page.locator('#learn1 .guide-section');
    await expect(sections).toHaveCount(8);   // syv afsnit og Test dig selv
    await expect(sections.first()).toHaveAttribute('open', '');
    await page.locator('#learn1 summary', { hasText: 'Nøgletal' }).click();
    const levels = await page.locator('.metric-list .level').allTextContents();
    const order = {'Let': 1, 'Mellem': 2, 'Avanceret': 3};
    expect(levels.map(l => order[l])).toEqual([...levels.map(l => order[l])].sort((a, b) => a - b));
    await page.locator('#learn1 summary', { hasText: 'Ordbog' }).click();
    await expect(page.locator('#learn1 .glossary')).toContainText('GAK');
    await expect(page.locator('#learn1 .glossary')).toContainText('Vekselgebyr');
    await page.locator('#learn1 summary', { hasText: 'Risiko' }).click();
    await expect(page.locator('.sector-table tbody tr')).toHaveCount(11);
    await expect(page.locator('#learn1 [data-rule="BOERNE_TOTAL"]')).toHaveText('72.000');
});

test('Lær: Fundamental og Teknisk analyse åbner fra menuen, og Tips & viden virker fra sin nye plads', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/index.html');
    const group = page.locator('#sidebar .nav-group[data-section="learn"]');
    await group.click();
    await expect(group).toHaveAttribute('aria-expanded', 'true');
    const sub = page.locator('#navSubLearn');

    // Fundamental analyse: sidehovedet, ti afsnit og Test dig selv med det første foldet ud, og noten om, at det ikke er rådgivning.
    await sub.getByRole('button', { name: 'Fundamental analyse', exact: true }).click();
    await expect(page.locator('#pageEyebrow')).toHaveText('Lær');
    await expect(page.locator('#pageTitle')).toHaveText('Fundamental analyse');
    const fundamental = page.locator('#learn2');
    await expect(fundamental).toBeVisible();
    await expect(fundamental.locator('.guide-section')).toHaveCount(11);
    await expect(fundamental.locator('.guide-section').first()).toHaveAttribute('open', '');
    await expect(fundamental.locator('.learn-company')).toContainText('Eksempel A/S');
    await expect(fundamental.locator('.guide-disclaimer')).toContainText('ikke personlig rådgivning');
    await fundamental.locator('summary', { hasText: 'Er prisen rimelig' }).click();
    await expect(fundamental.locator('.learn-calc', { hasText: 'P/E' }).first()).toContainText('28 ÷ 1,40 = 20');

    // Et link til et afsnit i Tips & viden åbner siden med afsnittet foldet ud.
    await fundamental.locator('summary', { hasText: 'Faldgruber' }).click();
    await fundamental.locator('#fundPitfalls').getByRole('button', { name: 'Tips & viden › Nøgletal' }).click();
    await expect(page.locator('#pageTitle')).toHaveText('Tips & viden');
    await expect(page.locator('#guideMetrics')).toHaveAttribute('open', '');
    await expect(page.locator('#learn1 .metric-list')).toBeInViewport();

    // Teknisk analyse: otte afsnit og Test dig selv, figurer med en tekst til skærmlæsere og noten om grænserne.
    await sub.getByRole('button', { name: 'Teknisk analyse', exact: true }).click();
    await expect(page.locator('#pageTitle')).toHaveText('Teknisk analyse');
    const technical = page.locator('#learn3');
    await expect(technical.locator('.guide-section')).toHaveCount(9);
    await technical.locator('summary', { hasText: 'Kursgrafer og lys' }).click();
    await expect(technical.getByRole('img', { name: /To lys/ })).toBeVisible();
    expect(await technical.locator('.learn-fig svg').evaluateAll(svgs => svgs.filter(svg => !svg.querySelector('title')?.textContent.trim()).length)).toBe(0);
    await expect(technical.locator('summary', { hasText: 'Grænserne' })).toBeVisible();
    await expect(technical.locator('.guide-disclaimer')).toContainText('ikke personlig rådgivning');

    // Tips & viden fra menuen under Lær - og positivlisten virker stadig dér.
    await sub.getByRole('button', { name: 'Tips & viden', exact: true }).click();
    await expect(page.locator('#learn1')).toBeVisible();
    await expect(page.locator('#learn2')).toBeHidden();
    await page.locator('#learn1 summary', { hasText: 'Skat og positivlisten' }).click();
    await page.getByLabel('Søg på ISIN eller navn', { exact: true }).fill('IE00B4L5Y983');
    await expect(page.locator('#etfResults .etf-hit')).toHaveCount(1);
    // Links i guiden åbner stadig værktøjerne under Investering.
    await page.locator('#learn1 summary', { hasText: 'Kontotyper' }).click();
    await page.locator('#learn1').getByRole('button', { name: 'ASK vs. Aktiedepot' }).click();
    await expect(page.locator('#tool1')).toBeVisible();
    await expect(page.locator('#pageTitle')).toHaveText('ASK vs. Aktiedepot');

    // Det gamle kald til Tips & viden (showTool(6)) åbner den nye plads.
    await page.evaluate(() => showTool(6));
    expect(await page.evaluate(() => document.body.dataset.section)).toBe('learn');
    await expect(page.locator('#learn1')).toBeVisible();
    expect(errors).toEqual([]);
});

test('Lær: et skjult Tips & viden fra før flytningen er stadig skjult', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => localStorage.setItem('hiddenTools', JSON.stringify(['tabBtn6'])));
    await page.reload();
    await expect(page.locator('#learnTabBtn1')).toBeHidden();
    await expect(page.locator('.ov-tool', { hasText: 'Tips & viden' })).toBeHidden();
    await expect(page.locator('.ov-tool', { hasText: 'Fundamental analyse' })).toBeVisible();
    const dialog = page.getByRole('dialog', { name: 'Indstillinger' });
    await openSettings(page, 'Værktøjer');
    await expect(dialog.getByLabel('Tips & viden')).not.toBeChecked();
    await expect(dialog.locator('#settingsToolsState')).toHaveText('10 af 11');
    // Grupperne står i menuens rækkefølge (Budget er en tracker og står ikke her).
    await expect(dialog.locator('.tool-choice legend')).toHaveText(['Investering', 'Bolig & lån', 'Lær']);
    await expect(dialog.locator('.tool-choice')).toHaveCount(3);
});

test('Lær: Prøv selv regner værdien ud, mens man trækker, og kan regne baglæns – også på dine egne tal', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/index.html');
    await page.evaluate(() => showLearnSection(2, 'fundModel'));
    const box = page.locator('#valueTry');
    await expect(box).toBeVisible();
    // Eksempel A/S med 8 % og 3 %: det samme som udregningen i teksten.
    await expect(box.locator('#valueResult')).toHaveText('28,84 kr.');
    await expect(box.locator('#valueVsPrice')).toHaveText('Kursen er 28 kr. Modellens værdi ligger 3 % over.');
    await expect(box.locator('#valueWorkings')).toContainText('144,2 ÷ (8 % − 3 %)');
    await expect(box.locator('#valueImplied')).toContainText('svarer til 2,9 % vækst om året for altid, når du kræver 8 % i afkast');

    // Skyderne kan bruges med tastaturet, og tallet ved siden af følger med.
    await box.getByLabel('Krævet afkast').focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(box.locator('#valueReturnOut')).toHaveText('9 %');
    await expect(box.getByLabel('Krævet afkast')).toHaveAttribute('aria-valuetext', '9 %');
    await expect(box.locator('#valueResult')).toHaveText('24,03 kr.');   // 144,2 ÷ 6 % ÷ 100
    await expect(box.locator('#valueVsPrice')).toContainText('14 % under');
    await box.getByLabel('Vækst om året for altid').fill('0');
    await expect(box.locator('#valueResult')).toHaveText('15,56 kr.');   // 140 ÷ 9 % ÷ 100

    // Dit eget selskab: felterne vises, og uden tal står der, hvad der mangler.
    await box.getByRole('button', { name: 'Dit eget selskab' }).click();
    await expect(box.getByRole('button', { name: 'Dit eget selskab' })).toHaveAttribute('aria-pressed', 'true');
    await expect(box.locator('#valueResult')).toHaveText('–');
    await expect(box.locator('#valueVsPrice')).toContainText('Skriv kurs, frie pengestrømme og antal aktier');
    await expect(box.locator('#valueImplied')).toBeHidden();
    await box.getByLabel('Krævet afkast').fill('8');
    await box.getByLabel('Vækst om året for altid').fill('2.5');
    await box.getByLabel('Kurs').fill('150');
    await box.getByLabel(/Frie pengestrømme/).fill('900');
    await box.getByLabel('Antal aktier').fill('120');
    await expect(box.locator('#valueResult')).toHaveText('139,77 kr.');   // 900 × 1,025 ÷ 5,5 % ÷ 120
    await expect(box.locator('#valueVsPrice')).toContainText('7 % under');
    await expect(box.locator('#valueImplied')).toContainText('2,9 %');
    // Negative pengestrømme: modellen siger det i stedet for at vise et tal.
    await box.getByLabel(/Frie pengestrømme/).fill('-20');
    await expect(box.locator('#valueResult')).toHaveText('–');
    await expect(box.locator('#valueVsPrice')).toContainText('positive frie pengestrømme');
    // Tilbage til Eksempel A/S.
    await box.getByRole('button', { name: 'Eksempel A/S' }).click();
    await expect(box.getByLabel('Kurs')).toBeHidden();
    await expect(box.locator('#valueResult')).toHaveText('26,09 kr.');   // 140 × 1,025 ÷ 5,5 % ÷ 100
    expect(errors).toEqual([]);
});

test('Lær: Regn selv giver P/E og direkte afkast med forklaring, også ved underskud', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => showLearnSection(1, 'guideMetrics'));
    const box = page.locator('#ratioTry');
    const tile = name => box.locator(`[data-ratio="${name}"]`);
    // Felterne starter med Eksempel A/S: 28 kr., 1,40 og 0,70.
    await expect(tile('pe')).toContainText('20');
    await expect(tile('pe')).toContainText('Du betaler 20 kr. for hver krone');
    await expect(tile('earningsYield').locator('.ratio-num')).toHaveText('5 %');
    await expect(tile('dividendYield').locator('.ratio-num')).toHaveText('2,5 %');
    await expect(tile('payout').locator('.ratio-num')).toHaveText('50 %');
    await expect(box.getByRole('button', { name: 'Sæt Eksempel A/S ind igen' })).toBeHidden();

    // Et dansk tal med komma regnes med, mens man skriver.
    await box.getByLabel(/Indtjening pr. aktie/).fill('2,80');
    await expect(tile('pe').locator('.ratio-num')).toHaveText('10');
    // Underskud: P/E og udbyttegrad giver ingen mening.
    await box.getByLabel(/Indtjening pr. aktie/).fill('-1');
    await expect(tile('pe').locator('.ratio-num')).toHaveText('–');
    await expect(tile('pe')).toContainText('underskud');
    await expect(tile('earningsYield').locator('.ratio-num')).toHaveText('−3,6 %');
    await expect(tile('payout').locator('.ratio-num')).toHaveText('–');
    // Mere udbytte end overskud: en advarsel.
    await box.getByLabel(/Indtjening pr. aktie/).fill('0.5');
    await expect(tile('payout')).toHaveClass(/is-warn/);
    await expect(tile('payout')).toContainText('udbetaler mere, end det tjener');
    // Intet udbytte.
    await box.getByLabel(/Udbytte pr. aktie/).fill('');
    await expect(tile('dividendYield')).toContainText('betaler ikke udbytte');
    await box.getByRole('button', { name: 'Sæt Eksempel A/S ind igen' }).click();
    await expect(tile('pe').locator('.ratio-num')).toHaveText('20');
    await expect(box.getByRole('button', { name: 'Sæt Eksempel A/S ind igen' })).toBeHidden();
});

test('Lær: Regn selv viser, hvad ÅOP koster over mange år, med graf – og linket i Før du starter fører derned', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/index.html');
    await page.evaluate(() => { showSection('learn'); showLearnTool(1); });
    await page.locator('#guideStart').getByRole('button', { name: 'regn selv på, hvad den koster' }).click();
    const box = page.locator('#costTry');
    await expect(box).toBeInViewport();
    // 3.000 kr. om måneden i 30 år med 7 %, ÅOP 0,2 % mod 1,5 %.
    await expect(box.locator('#costResultLabel')).toHaveText('Forskel efter 30 år');
    await expect(box.locator('#costResult')).toHaveText('709.000 kr.');
    await expect(box.locator('#costResultSub')).toHaveText('Fond B ender med 21 % mindre end fond A.');
    await expect(box.locator('#costWorkings li')).toHaveText([
        'Fond A7 % − 0,2 % = 6,8 %3,38 mio. kr.',
        'Fond B7 % − 1,5 % = 5,5 %2,67 mio. kr.',
        'Indbetalt i alt3.000 kr. × 12 × 30 år1,08 mio. kr.'
    ]);
    await expect(box.locator('#costWhy')).toContainText('1,3 procentpoint om året');
    await expect(box).toContainText('Før skat. Bankens kurtage og depotgebyr kommer oveni ÅOP.');
    // Grafen har en linje pr. fond, med en værdi for hvert år fra start.
    const chart = await page.evaluate(() => {
        const c = Chart.getChart(document.getElementById('costChart'));
        return { width: c.width, lines: c.data.datasets.map(d => d.data.length) };
    });
    expect(chart.width).toBeGreaterThan(100);
    expect(chart.lines).toEqual([31, 31]);

    // Skyderne kan bruges med tastaturet.
    await box.getByLabel('Antal år').focus();
    for(let i = 0; i < 20; i++) await page.keyboard.press('ArrowLeft');
    await expect(box.locator('#costYearsOut')).toHaveText('10 år');
    await expect(box.getByLabel('Antal år')).toHaveAttribute('aria-valuetext', '10 år');
    await expect(box.locator('#costResultLabel')).toHaveText('Forskel efter 10 år');
    await expect(box.locator('#costResultSub')).toContainText('6,5 % mindre');
    expect(await page.evaluate(() => Chart.getChart(document.getElementById('costChart')).data.datasets[0].data.length)).toBe(11);

    // Den billigste fond kan stå som B, og et dansk tal med komma regnes med.
    await box.getByLabel(/ÅOP i fond A/).fill('2');
    await box.getByLabel(/ÅOP i fond B/).fill('0,5');
    await expect(box.locator('#costResultSub')).toHaveText('Fond A ender med 7,4 % mindre end fond B.');
    // Samme ÅOP: ingen forskel, og forklaringen forsvinder.
    await box.getByLabel(/ÅOP i fond A/).fill('0.5');
    await expect(box.locator('#costResult')).toHaveText('0 kr.');
    await expect(box.locator('#costResultSub')).toHaveText('Samme ÅOP giver samme slutbeløb.');
    await expect(box.locator('#costWhy')).toBeHidden();
    // Et tomt felt: der står, hvad der mangler, i stedet for et tal.
    await box.getByLabel(/Indskud pr. måned/).fill('');
    await expect(box.locator('#costResult')).toHaveText('–');
    await expect(box.locator('#costResultSub')).toContainText('Skriv indskuddet');
    await expect(box.locator('#costDetails')).toBeHidden();
    expect(errors).toEqual([]);
});

test('Lær: Test dig selv giver forklaring efter hvert svar, husker svarene og kan tages igen', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/index.html');
    // Alle spørgsmål henviser til et afsnit, der findes på samme side.
    const missing = await page.evaluate(() => Object.entries(LEARN_QUIZ).flatMap(([n, qs]) =>
        qs.filter(q => !document.querySelector(`#learn${n} #${q.see}.guide-section`)).map(q => `${n}: ${q.see}`)));
    expect(missing).toEqual([]);

    await page.evaluate(() => showLearnSection(3, 'techQuiz'));
    const quiz = page.locator('#techQuiz');
    await expect(quiz.locator('.quiz-pill')).toBeHidden();
    await expect(quiz.locator('.quiz-count')).toHaveText('Spørgsmål 1 af 6');
    const correct = await page.evaluate(() => LEARN_QUIZ[3].map(q => q.answer));

    // Første spørgsmål forkert: det rigtige svar vises, med en forklaring og et link til afsnittet.
    const wrong = (correct[0] + 1) % 4;
    await quiz.locator('.quiz-option').nth(wrong).click();
    await expect(quiz.locator('.quiz-option').nth(correct[0])).toHaveClass(/is-right/);
    await expect(quiz.locator('.quiz-option').nth(wrong)).toHaveClass(/is-wrong/);
    await expect(quiz.locator('.quiz-option').first()).toBeDisabled();
    await expect(quiz.locator('.quiz-feedback')).toContainText('Ikke helt – det rigtige svar er');
    await expect(quiz.getByRole('button', { name: 'Næste spørgsmål' })).toBeFocused();
    await expect(quiz.locator('.quiz-pill')).toHaveText('1 af 6 besvaret');   // "besvaret" kun for skærmlæsere
    await quiz.getByRole('button', { name: 'Læs afsnit 2' }).click();
    await expect(page.locator('#techCandles')).toHaveAttribute('open', '');
    await expect(page.locator('#techCandles summary')).toBeInViewport();

    // Resten rigtigt.
    await quiz.getByRole('button', { name: 'Næste spørgsmål' }).click();
    await expect(quiz.locator('.quiz-q')).toBeFocused();
    for(let i = 1; i < correct.length; i++){
        await quiz.locator('.quiz-option').nth(correct[i]).click();
        await expect(quiz.locator('.quiz-feedback')).toContainText('Rigtigt!');
        await quiz.locator('.quiz-next').click();
    }
    await expect(quiz.locator('.quiz-score')).toHaveText('5 af 6 rigtige');
    await expect(quiz.locator('.quiz-pill')).toHaveText('5 af 6 rigtige');
    await expect(quiz.locator('.quiz-review .is-wrong')).toHaveCount(1);
    await expect(quiz.locator('.quiz-review .is-wrong')).toContainText('Læs afsnit 2');

    // Svarene huskes på enheden, også efter en genindlæsning.
    await page.reload();
    await page.evaluate(() => showLearnSection(3, 'techQuiz'));
    await expect(quiz.locator('.quiz-score')).toHaveText('5 af 6 rigtige');
    await quiz.getByRole('button', { name: 'Tag testen igen' }).click();
    await expect(quiz.locator('.quiz-count')).toHaveText('Spørgsmål 1 af 6');
    await expect(quiz.locator('.quiz-pill')).toBeHidden();
    // De andre sider har deres egen test, og satserne står med årets tal.
    await page.evaluate(() => showLearnSection(1, 'guideQuiz'));
    await expect(page.locator('#guideQuiz .quiz-count')).toHaveText('Spørgsmål 1 af 6');
    expect(errors).toEqual([]);
});

test('Lær på telefonen: arket Værktøjer har Lær, og siderne passer i bredden med alle afsnit foldet ud @mobil', async ({ page }) => {
    await page.goto('/index.html');
    const phone = await page.evaluate(() => window.innerWidth <= 640);
    test.skip(!phone, 'bundmenuen findes kun på telefoner');
    const bar = page.getByRole('navigation', { name: 'Bundmenu' });
    await bar.getByRole('button', { name: 'Værktøjer', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Værktøjer' });
    await sheet.getByRole('button', { name: 'Teknisk analyse' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.locator('#pageTitle')).toHaveText('Teknisk analyse');
    await expect(bar.getByRole('button', { name: 'Værktøjer', exact: true })).toHaveAttribute('aria-current', 'page');
    for(const n of [1, 2, 3]){
        await page.evaluate(n => {
            showLearnTool(n);
            document.querySelectorAll(`#learn${n} details`).forEach(d => { d.open = true; });
        }, n);
        await page.waitForTimeout(100);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, `learn${n}`).toBeLessThanOrEqual(1);
        // Figurerne og udregningerne holder sig inden for deres afsnit.
        const outside = await page.evaluate(n => [...document.querySelectorAll(`#learn${n} .learn-fig, #learn${n} .learn-calc, #learn${n} .learn-company, #learn${n} .learn-try, #learn${n} .quiz`)]
            .filter(node => {
                const box = node.getBoundingClientRect();
                const body = node.closest('.guide-section').getBoundingClientRect();
                return box.left < body.left - 1 || box.right > body.right + 1 || node.scrollWidth > node.clientWidth + 1;
            }).map(node => node.className), n);
        expect(outside, `learn${n}`).toEqual([]);
    }
});

test('prognosen kan slås fra og til, og valget huskes', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        const nw = (date, value) => ({date, value, liquid:value, netCatKontanter:value, netCatAktier:0, netCatPension:0, netCatFrivaerdi:0, netCatAndet:0, debt:0});
        localStorage.setItem('netWorthHistory', JSON.stringify([nw('2025-09-30', 400000), nw('2026-09-30', 520000)]));
    });
    await page.reload();
    await page.getByRole('button', { name: 'Formue', exact: true }).click();
    const toggle = page.getByRole('button', { name: 'Prognose' });
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => netWorthHistoryChart.data.datasets[2].data.length)).toBe(0);
    await page.reload();
    await page.getByRole('button', { name: 'Formue', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Prognose' })).toHaveAttribute('aria-pressed', 'false');
});

test('oversigt og sidemenu: nøgletal fra de andre dele, sidehovedet følger med, og telefonmenuen åbner og lukker', async ({ page }) => {
    await page.goto('/index.html');
    await expect(page.locator('#pageTitle')).toHaveText('Din økonomi');
    await expect(page.locator('#ovNext')).toContainText('Skriv dine aktiver og din gæld ind.');

    await page.evaluate(() => {
        const nw = (date, value) => ({date, value, liquid:value, netCatKontanter:value / 2, netCatAktier:value / 2, netCatPension:0, netCatFrivaerdi:0, netCatAndet:0, debt:0});
        localStorage.setItem('netWorthHistory', JSON.stringify([nw('2026-07-31', 500000), nw('2026-08-31', 520000)]));
        localStorage.setItem('budgetItems', JSON.stringify({catBolig:[{label:'Husleje', amount:10000}], catOpsparing:[{label:'Aktier', amount:2000}]}));
    });
    await page.reload();
    await expect(page.locator('#ovNetWorth')).toHaveText('520.000 kr.');
    await expect(page.locator('#ovNetWorthSub')).toContainText('+20.000 kr. siden 31. jul.');
    await expect(page.locator('#ovBudget')).toHaveText('12.000 kr.');
    // 20.000 kr. på en måned (31 dage = 1,018 mdr.) = 19.639 kr. i snit pr. måned.
    await expect(page.locator('#ovGrowth')).toHaveText('+19.639 kr.');
    await expect(page.locator('#ovGrowthSub')).toHaveText('i snit siden 31. jul.');
    expect(await page.evaluate(() => overviewChart.data.datasets[0].data)).toEqual([500000, 520000]);
    await expect(page.locator('#ovSplit .ov-split-item')).toHaveCount(2);

    // Menuen: Investering folder sine værktøjer ud, og sidehovedet viser område og værktøj.
    // Et klik på "Investering" folder kun gruppen ud - siden skifter først ved et værktøj.
    const group = page.getByRole('button', { name: 'Investering', exact: true });
    await group.click();
    await expect(group).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#pageTitle')).toHaveText('Din økonomi');
    await page.getByRole('button', { name: 'ASK vs. Aktiedepot', exact: true }).click();
    await expect(page.locator('#pageEyebrow')).toHaveText('Investering');
    await expect(page.locator('#pageTitle')).toHaveText('ASK vs. Aktiedepot');
    await group.click();
    await expect(group).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('button', { name: 'FIRE-beregner (4%-reglen)', exact: true })).toBeHidden();
    await group.click();
    // Kun én gruppe åben ad gangen: åbnes Bolig & lån, foldes Investering sammen.
    const housing = page.getByRole('button', { name: 'Bolig & lån', exact: true });
    await housing.click();
    await expect(housing).toHaveAttribute('aria-expanded', 'true');
    await expect(group).toHaveAttribute('aria-expanded', 'false');
    await group.click();
    await expect(housing).toHaveAttribute('aria-expanded', 'false');
    await page.getByRole('button', { name: 'FIRE-beregner (4%-reglen)', exact: true }).click();
    await expect(page.locator('#pageTitle')).toHaveText('FIRE-beregner (4%-reglen)');
    await expect(page.locator('#tool3')).toBeVisible();

    // Genvej fra oversigten til et værktøj.
    await page.getByRole('button', { name: 'Oversigt', exact: true }).click();
    await page.locator('.ov-tool', { hasText: 'Gældsafvikling' }).click();
    await expect(page.locator('#pageEyebrow')).toHaveText('Bolig & lån');
    await expect(page.locator('#housing3')).toBeVisible();
});

test('telefonmenuen åbner fra knappen, lukker ved valg og med Esc @mobil', async ({ page }) => {
    await page.goto('/index.html');
    // Telefoner har bundmenuen i stedet; menuknappen findes kun på tablets.
    const tablet = await page.evaluate(() => window.innerWidth <= 900 && window.innerWidth > 640);
    test.skip(!tablet, 'kun når menuen er skjult bag en knap');
    const menu = page.getByRole('button', { name: 'Åbn menu' });
    await menu.click();
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('button', { name: 'Budget', exact: true }).click();
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#pageTitle')).toHaveText('Dit budget');
    await menu.click();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
});

test('formue uden data: graferne viser ingen akser (ingen "jan. 1970"), kun "Ingen data endnu"', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => showSection('formue'));
    expect(await page.evaluate(() => [netWorthHistoryChart, netWorthCompositionChart].map(c => c.options.scales.x.display || c.options.scales.y.display))).toEqual([false, false]);
    await expect(page.locator('#netWorthHistoryChartEmpty')).toBeVisible();
    await page.evaluate(() => {
        localStorage.setItem('netWorthHistory', JSON.stringify([{date:'2026-08-31', value:1000, liquid:1000, netCatKontanter:1000, netCatAktier:0, netCatPension:0, netCatFrivaerdi:0, netCatAndet:0, debt:0}]));
        renderNetWorthHistory();
    });
    expect(await page.evaluate(() => netWorthHistoryChart.options.scales.x.display)).toBe(true);
});

test('indstillinger åbner som en dialog med sløret baggrund og lukker med Esc og klik udenfor', async ({ page }) => {
    await page.goto('/index.html');
    await page.locator('#settingsBtn').click();
    const dialog = page.getByRole('dialog', { name: 'Indstillinger' });
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate(d => d.open && d.matches(':modal'))).toBe(true);
    await expect(dialog.locator('summary', { hasText: 'Data og backup' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    await page.locator('#settingsBtn').click();
    await page.mouse.click(5, 5);                        // på den slørede baggrund
    await expect(dialog).toBeHidden();

    // Indstillingerne virker stadig: temaet skifter (fra det, systemet startede med).
    await openSettings(page, 'Udseende og app');
    const theme = () => page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    const before = await theme();
    await dialog.getByLabel('Lyst tema').click();
    expect(await theme()).toBe(before === 'light' ? 'dark' : 'light');
});

test('periodevælger, foldbar "Tilføj datapunkt" og nødopsparingens anbefalede zone', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        // Månedlige datapunkter over godt 4 år.
        const pts = [];
        for(let i = 0; i < 50; i++){
            const d = new Date(Date.UTC(2022, 7 + i, 28)).toISOString().slice(0, 10);
            pts.push({date: d, value: 300000 + i * 5000, liquid: 100000, netCatKontanter: 60000, netCatAktier: 40000, netCatPension: 0, netCatFrivaerdi: 0, netCatAndet: 0, debt: 0});
        }
        localStorage.setItem('netWorthHistory', JSON.stringify(pts));
        localStorage.setItem('budgetItems', JSON.stringify({catBolig:[{label:'Husleje', amount:10000}]}));
    });
    await page.reload();
    const period = page.locator('#ovPeriod');
    expect(await period.locator('option').allTextContents()).toEqual(['Alt', '1 år', '3 år']);   // ikke 5 år - dataene rækker kun 4
    await expect(period).toHaveValue('0');   // "Alt" som udgangspunkt
    expect(await page.evaluate(() => overviewChart.data.datasets[0].data.length)).toBe(50);
    await expect(page.locator('#ovChartSub')).toContainText('siden');
    await period.selectOption('1');
    expect(await page.evaluate(() => overviewChart.data.datasets[0].data.length)).toBe(13);
    await period.selectOption('3');
    expect(await page.evaluate(() => overviewChart.data.datasets[0].data.length)).toBe(37);
    // Ændringen i perioden står under titlen: 36 måneder × 5.000 kr. fra 365.000 kr.
    await expect(page.locator('#ovChartChange')).toHaveText('+180.000 kr. (+49,3 %)');
    await expect(page.locator('#ovChartChange')).toHaveClass(/is-up/);

    // Formue: "Tilføj datapunkt" foldes sammen, og det huskes.
    await page.getByRole('button', { name: 'Formue', exact: true }).click();
    const toggle = page.locator('#nwEntryPanel .panel-toggle');
    await toggle.click();
    await expect(page.getByLabel('Aktier & værdipapirer', { exact: true })).toBeHidden();
    await page.reload();
    await page.getByRole('button', { name: 'Formue', exact: true }).click();
    await expect(page.locator('#nwEntryPanel .panel-toggle')).toHaveAttribute('aria-expanded', 'false');
    await page.locator('#nwEntryPanel .panel-toggle').click();
    await expect(page.getByLabel('Aktier & værdipapirer', { exact: true })).toBeVisible();

    // Nødopsparing: 60.000 kr. / 10.000 kr. = 6 mdr. -> 2/3 af skalaen (0-9 mdr.), og forklaringen er foldet.
    expect(await page.locator('#bufferFill').evaluate(n => n.style.width)).toBe('66.6667%');
    await expect(page.locator('.buffer-zone-label')).toHaveText('Anbefalet: 3–6 mdr.');
    await expect(page.getByText('En tommelfingerregel er at have')).toBeHidden();
});

test('oversigten beholder sit layout, når man går til en anden side og tilbage @mobil', async ({ page }) => {
    await page.goto('/index.html');
    const layout = () => page.evaluate(() => {
        const box = sel => document.querySelector(sel).getBoundingClientRect();
        const kpis = box('.overview-kpis'), chart = box('.ov-chart-panel');
        // Kun de viste kort: skjulte kort (fx Denne måned uden budget) har ingen plads på siden.
        const panels = [...document.querySelectorAll('#section-overview .panel')].filter(p => p.getClientRects().length)
            .map(p => p.getBoundingClientRect()).sort((a, b) => a.top - b.top);
        // Mindste lodrette afstand mellem to kort, der står under hinanden.
        const gaps = panels.slice(1).map((p, i) => p.top - panels[i].bottom).filter(g => g > -1);
        return {chartFirst: chart.top < kpis.top, minGap: Math.min(...gaps)};
    });
    const before = await layout();
    await page.evaluate(() => { showSection('budget'); showSection('overview'); });
    const after = await layout();
    expect(after).toEqual(before);
    expect(after.minGap).toBeGreaterThanOrEqual(8);
    const width = await page.evaluate(() => window.innerWidth);
    expect(after.chartFirst).toBe(width <= 1250);
});

test('porteføljetrackeren: "Tilføj datapunkt" foldes sammen og huskes, og backup og udskrift står kun i indstillingerne', async ({ page }) => {
    await page.goto('/index.html');
    await expect(page.getByRole('button', { name: /Udskriv overblik/ })).toBeHidden();
    await expect(page.getByRole('button', { name: 'Tag backup' })).toHaveCount(0);
    await openSettings(page, 'Data og backup');
    const settings = page.getByRole('dialog', { name: 'Indstillinger' });
    await expect(settings.getByRole('button', { name: 'Gem mine data' })).toBeVisible();
    await expect(settings.getByRole('button', { name: 'Udskriv overblik (PDF)' })).toBeVisible();
    await page.keyboard.press('Escape');

    await page.evaluate(() => showTool(4));
    const toggle = page.locator('#ptEntryPanel .panel-toggle');
    await expect(toggle).toHaveText('Tilføj datapunkt');
    await expect(page.locator('#ptStockValue')).toBeVisible();
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#ptStockValue')).toBeHidden();
    await page.reload();
    await page.evaluate(() => showTool(4));
    await expect(page.locator('#ptStockValue')).toBeHidden();
    await page.locator('#ptEntryPanel .panel-toggle').click();
    await expect(page.locator('#ptStockValue')).toBeVisible();
    // Formue-panelet er uafhængigt af porteføljens.
    await page.evaluate(() => showSection('formue'));
    await expect(page.locator('#nwEntryPanel .panel-toggle')).toHaveAttribute('aria-expanded', 'true');
});

test('oversigten i én kolonne har grafen øverst, og på telefon er graferne bredere end høje @mobil', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        const pts = [];
        for(let i = 0; i < 50; i++){
            const d = new Date(Date.UTC(2022, 7 + i, 28)).toISOString().slice(0, 10);
            pts.push({date: d, value: 300000 + i * 5000, liquid: 100000, netCatKontanter: 60000, netCatAktier: 40000, netCatPension: 0, netCatFrivaerdi: 0, netCatAndet: 0, debt: 0});
        }
        localStorage.setItem('netWorthHistory', JSON.stringify(pts));
        localStorage.setItem('budgetItems', JSON.stringify({catBolig:[{label:'Husleje', amount:10000}]}));
    });
    await page.reload();
    const width = await page.evaluate(() => window.innerWidth);
    const top = sel => page.locator(sel).evaluate(e => e.getBoundingClientRect().top);
    const chartTop = await top('.ov-chart-panel'), kpiTop = await top('.overview-kpis');
    if(width <= 1250) expect(chartTop, `grafen over nøgletallene ved ${width}px`).toBeLessThan(kpiTop);
    else expect(kpiTop, `nøgletallene øverst ved ${width}px`).toBeLessThan(chartTop);

    if(width > 640) return;
    for(const view of VIEWS){
        await openView(page, view);
        const tall = await page.evaluate(() => [...document.querySelectorAll('canvas')]
            .filter(c => c.offsetParent !== null)
            .map(c => ({id: c.id, w: c.getBoundingClientRect().width, h: c.getBoundingClientRect().height}))
            .filter(c => c.h > c.w));
        expect(tall, `${view.join('/')} ved ${width}px`).toEqual([]);
    }
});

test('app-ikonet kan vælges i ametyst, midnat eller hvid, før appen lægges på hjemmeskærmen', async ({ page }) => {
    await page.goto('/index.html');
    const links = () => page.evaluate(() => [document.querySelector('link[rel="apple-touch-icon"]').getAttribute('href'), document.querySelector('link[rel="manifest"]').getAttribute('href')]);
    expect(await links()).toEqual(['icons/apple-touch-icon.png', 'manifest.webmanifest']);

    // Valget står altid under "App" i indstillingerne.
    await openSettings(page, 'Udseende og app');
    const dialog = page.getByRole('dialog', { name: 'Indstillinger' });
    await expect(dialog.getByRole('radio', { name: 'Ametyst' })).toBeChecked();
    await dialog.getByText('Midnat', { exact: true }).click();
    await expect(dialog.getByRole('radio', { name: 'Midnat' })).toBeChecked();
    expect(await links()).toEqual(['icons/black/apple-touch-icon.png', 'manifest-black.webmanifest']);

    // Valget huskes.
    await page.reload();
    expect(await links()).toEqual(['icons/black/apple-touch-icon.png', 'manifest-black.webmanifest']);
    await openSettings(page, 'Udseende og app');
    await expect(dialog.getByRole('radio', { name: 'Midnat' })).toBeChecked();
    await dialog.getByText('Hvid', { exact: true }).click();
    expect(await links()).toEqual(['icons/white/apple-touch-icon.png', 'manifest-white.webmanifest']);
});

test('Formue: infoboksen om tallene fra seneste månedsstatus kan lukkes, og den forbliver lukket', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        localStorage.setItem('netWorthHistory', JSON.stringify([{date:'2026-08-31', value:100000, liquid:100000, netCatKontanter:100000, netCatAktier:0, netCatPension:0, netCatFrivaerdi:0, netCatAndet:0, debt:0}]));
    });
    await page.reload();
    await page.evaluate(() => showSection('formue'));
    const note = page.locator('#netWorthSourceNote');
    await expect(note).toBeVisible();
    await note.getByRole('button', { name: 'Luk' }).click();
    await expect(note).toBeHidden();
    await page.reload();
    await page.evaluate(() => showSection('formue'));
    await expect(note).toBeHidden();
});

test('påmindelsen om månedsstatus holder sig inden for skærmen @mobil', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        document.getElementById('monthlyReminderText').textContent = 'Tid til månedsstatus: gem dine tal for september, så din formue- og porteføljehistorik bliver ved med at være komplet.';
        document.getElementById('monthlyReminderBanner').hidden = false;
    });
    const banner = page.locator('#monthlyReminderBanner');
    const box = await banner.boundingBox();
    const overflow = await banner.evaluate(b => [...b.querySelectorAll('button')].map(x => x.getBoundingClientRect().right - b.getBoundingClientRect().right));
    expect(Math.max(...overflow)).toBeLessThanOrEqual(1);
    expect(box.x + box.width).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth) + 1);
});

test('Månedsoverblik: vælg år og måned eller hele året, og se ændringen i hver kategori og porteføljens afkast', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        const nw = (date, value, pension, aktier, debt) => ({date, value, liquid: value - pension + debt, netCatKontanter: 50000, netCatAktier: aktier, netCatPension: pension, netCatFrivaerdi: 0, netCatAndet: 0, debt});
        localStorage.setItem('netWorthHistory', JSON.stringify([nw('2025-12-31', 300000, 100000, 170000, 20000), nw('2026-08-31', 400000, 120000, 250000, 20000), nw('2026-09-30', 412000, 123000, 257000, 18000)]));
        localStorage.setItem('portfolioHistory', JSON.stringify([
            {date:'2026-08-31', portfolioValue:250000, stockValue:240000, cash:10000, deposit:0},
            {date:'2026-09-30', portfolioValue:257000, stockValue:250000, cash:7000, deposit:3000, dividend:400}
        ]));
    });
    await page.reload();
    await page.getByRole('button', { name: 'Månedsoverblik', exact: true }).click();
    await expect(page.locator('#pageTitle')).toHaveText('Måned for måned');

    // Standard: den seneste måned (september 2026, sammenlignet med august).
    await expect(page.locator('#monthYear')).toHaveValue('2026');
    await expect(page.locator('#monthPeriod')).toHaveValue('9');
    await expect(page.locator('#monthRange')).toContainText('fra din månedsstatus 31. aug. 2026 til 30. sep. 2026');
    await expect(page.locator('#monthNetWorth')).toHaveText('+12.000 kr.');
    await expect(page.locator('#monthNetWorth')).toHaveClass(/positive/);       // stigninger er grønne
    await expect(page.locator('.month-span')).toHaveCount(0);                  // august → september er én måned
    await expect(page.locator('#monthPension')).toHaveText('+3.000 kr.');
    await expect(page.locator('#monthPensionSub')).toContainText('120.000 → 123.000 kr. (+2,5 %)');
    await expect(page.locator('#monthReturn')).toHaveText('+4.000 kr.');        // 7.000 kr. mere, heraf 3.000 kr. indskud
    await expect(page.locator('#monthReturnSub')).toContainText('+3.000 kr. indskudt');
    const debtRow = page.locator('#monthTableBody tr', { hasText: 'Gæld' });
    await expect(debtRow.locator('td').nth(3)).toContainText('−2.000 kr.');
    await expect(debtRow.locator('td').nth(3)).toHaveClass(/is-up/);           // mindre gæld er godt

    // Hele året: fra 31. dec. 2025.
    await page.locator('#monthPeriod').selectOption('0');
    await expect(page.locator('#monthNetWorth')).toHaveText('+112.000 kr.');
    await expect(page.locator('#monthRange')).toContainText('Hele 2026');
    // Et år med kun én status: intet at sammenligne med. Nyt år viser hele året.
    await page.locator('#monthYear').selectOption('2025');
    await expect(page.locator('#monthPeriod')).toHaveValue('0');
    await expect(page.locator('#monthNetWorthSub')).toHaveText('Første månedsstatus – intet at sammenligne med');
    await page.locator('#monthPeriod').selectOption('12');
    await page.locator('#monthYear').selectOption('2026');
    await expect(page.locator('#monthPeriod')).toHaveValue('0');
    await expect(page.locator('#monthRange')).toContainText('Hele 2026');
});

test('Månedsoverblik uden data forklarer, hvordan man kommer i gang', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => showSection('month'));
    await expect(page.locator('#monthEmpty')).toBeVisible();
    await expect(page.locator('#monthContent')).toBeHidden();
});

test('Månedsoverblik uden data har et link til den første månedsstatus (ingen stor knap), og siden opdateres, når den er gemt', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => showSection('month'));
    await expect(page.locator('#monthEmpty')).toBeVisible();
    await expect(page.locator('#section-month').getByRole('button', { name: '+ Månedsstatus' })).toHaveCount(0);
    await page.locator('#monthEmpty').getByRole('button', { name: 'Gem din første månedsstatus' }).click();
    const dialog = page.getByRole('dialog', { name: 'Månedsstatus' });
    await dialog.getByLabel('Dato').fill('2026-09-30');
    await dialog.getByLabel('Bank- og opsparingskonti', { exact: true }).fill('50000');
    await dialog.getByRole('button', { name: 'Gem i begge' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('#monthEmpty')).toBeHidden();
    await expect(page.locator('#monthContent')).toBeVisible();
    await expect(page.locator('#monthNetWorth')).toHaveText('50.000 kr.');
});

test('Månedsoverblik markerer en måned, der dækker flere måneder, når der mangler en månedsstatus', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        const nw = (date, value) => ({date, value, liquid: value, netCatKontanter: value, netCatAktier: 0, netCatPension: 0, netCatFrivaerdi: 0, netCatAndet: 0, debt: 0});
        localStorage.setItem('netWorthHistory', JSON.stringify([nw('2026-07-31', 410000), nw('2026-09-30', 400000)]));
    });
    await page.reload();
    await page.evaluate(() => showSection('month'));
    await expect(page.locator('#monthRange .month-span')).toHaveText('2 mdr.');
    await expect(page.locator('#monthNetWorthSub')).toContainText('· 2 mdr.');
    await expect(page.locator('#monthNetWorth')).toHaveText('−10.000 kr.');
    await expect(page.locator('#monthNetWorth')).toHaveClass(/negative/);       // fald er røde
    // Hele året dækker hele perioden og får intet mærke.
    await page.locator('#monthPeriod').selectOption('0');
    await expect(page.locator('#monthRange .month-span')).toHaveCount(0);
});

test('i den installerede app står ikonvalget der stadig, med en forklaring på, hvordan man skifter', async ({ page }) => {
    await page.addInitScript(() => { Object.defineProperty(navigator, 'standalone', { value: true }); });
    await page.goto('/index.html');
    await openSettings(page, 'Udseende og app');
    const dialog = page.getByRole('dialog', { name: 'Indstillinger' });
    await expect(dialog.getByRole('radio', { name: 'Ametyst' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Installér som app' })).toBeHidden();
    await expect(dialog.locator('#appIconHint')).toContainText('Åbn siden i Safari');
});

// ---- Safari på iPhone og iPad: Safari sletter selv data fra sider, man ikke har brugt i 7 dage ----

/** Tal, der ville gå tabt, og en backup taget for `backupDaysAgo` dage siden. Kun Safari- og backup-skridt er tilbage i Næste skridt. */
async function seedUserData(page, backupDaysAgo){
    await page.evaluate(days => {
        localStorage.setItem('hasSeenIntroBanner', 'true');
        localStorage.setItem('netWorthHistory', JSON.stringify([{date: '2026-09-30', value: 100000, liquid: 100000, netCatKontanter: 100000, netCatAktier: 0, netCatPension: 0, netCatFrivaerdi: 0, netCatAndet: 0, debt: 0}]));
        localStorage.setItem('budgetItems', JSON.stringify({catBolig: [{label: 'Husleje', amount: 5000}]}));
        localStorage.setItem('netWorthGoals', JSON.stringify([{id: 'g', name: 'Mål', metric: 'value', target: 200000, deadline: null}]));
        localStorage.setItem('monthlyReminderOff', '1');
        localStorage.setItem('firstDataAt', String(Date.now() - 90 * 86400000));
        localStorage.setItem('lastBackupAt', String(Date.now() - days * 86400000));
    }, backupDaysAgo);
    await page.reload();
}

const isIOSProject = testInfo => ['iphone', 'ipad'].includes(testInfo.project.name);

test('Safari på iPhone og iPad: Næste skridt viser, hvordan tallene kommer over i appen, og kan skjules i 30 dage @mobil', async ({ page }, testInfo) => {
    const errors = collectErrors(page);
    // En dato uden kalenderpåmindelser (frister for skat og pension), så kun Safari-skridtet står der.
    await page.clock.setFixedTime(new Date('2026-10-15T12:00:00'));
    await page.goto('/index.html');
    await seedUserData(page, 0);
    const steps = page.locator('#ovNext li');
    if(!isIOSProject(testInfo)){
        // Computer og Android: intet Safari-skridt (og med en frisk backup heller ikke andet).
        await expect(page.locator('#ovNext')).not.toContainText('Safari');
        await expect(page.locator('#ovNextPanel')).toBeHidden();
        expect(errors).toEqual([]);
        return;
    }
    await expect(steps).toHaveCount(1);
    await expect(steps.nth(0)).toContainText('Du bruger Økonomis i Safari. Safari sletter selv data fra sider, du ikke har brugt i 7 dage');

    await steps.nth(0).getByRole('button', { name: 'Sådan gør du' }).click();
    const device = testInfo.project.name === 'ipad' ? 'iPad' : 'iPhone';
    const dialog = page.getByRole('dialog', { name: `Behold dine tal på ${device}` });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.keep-steps > li strong')).toHaveText(['Gem dine tal i en fil', 'Læg appen på hjemmeskærmen', 'Hent tallene ind i appen']);
    await expect(dialog.getByRole('button', { name: 'Gem mine data' })).toBeVisible();
    await expect(dialog).toContainText('Føj til hjemmeskærm');
    await expect(dialog).toContainText('Hent data fra fil');
    // Dialogen passer i bredden på telefonen.
    const box = await dialog.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width);
    await dialog.getByRole('button', { name: 'Færdig' }).click();
    await expect(dialog).toBeHidden();

    // × skjuler skridtet i 30 dage, og det huskes.
    await steps.nth(0).getByRole('button', { name: /^Skjul: Du bruger Økonomis i Safari/ }).click();
    await expect(page.locator('#ovNextPanel')).toBeHidden();
    const until = await page.evaluate(() => JSON.parse(localStorage.getItem('nextStepsHidden')).safari - Date.now());
    expect(Math.round(until / 86400000)).toBe(30);
    await page.reload();
    await expect(page.locator('#ovNextPanel')).toBeHidden();
    expect(errors).toEqual([]);
});

test('Safari på iPhone og iPad: uden tal er der intet Safari-skridt, og Installér som app i indstillingerne viser kun, hvordan appen lægges på @mobil', async ({ page }, testInfo) => {
    test.skip(!isIOSProject(testInfo), 'kun iPhone og iPad');
    await page.goto('/index.html');
    await expect(page.locator('#ovNext')).not.toContainText('Safari');
    await page.evaluate(() => toggleSettings(true, 'look'));   // på telefonen ligger indstillingerne under Mere
    await page.getByRole('dialog', { name: 'Indstillinger' }).getByRole('button', { name: 'Installér som app' }).click();
    const dialog = page.getByRole('dialog', { name: 'Læg appen på hjemmeskærmen' });
    await expect(dialog.locator('.keep-steps > li strong')).toHaveText(['Læg appen på hjemmeskærmen']);
    await expect(dialog).toContainText('Tilpas');   // tippet om ikonfarver
});

test('backup-påmindelsen kommer efter 7 dage i Safari på iPhone og iPad, ellers efter 30 @mobil', async ({ page }, testInfo) => {
    await page.goto('/index.html');
    await seedUserData(page, 8);
    const banner = page.locator('#backupBanner');
    if(isIOSProject(testInfo)){
        await expect(banner).toBeVisible();
        await expect(banner).toContainText('Det er 8 dage siden, du sidst tog en backup. I Safari kan dine tal blive slettet efter 7 dage uden brug');
        await expect(page.locator('#ovNext')).toContainText('Tag en backup');
        // Udsættelsen er stadig en uge.
        await banner.getByRole('button', { name: 'Påmind mig om en uge' }).click();
        await expect(banner).toBeHidden();
    } else {
        await expect(banner).toBeHidden();
        await expect(page.locator('#ovNext')).not.toContainText('Tag en backup');
        await seedUserData(page, 31);
        await expect(banner).toContainText('Det er 31 dage siden');
        await expect(banner).not.toContainText('Safari');
    }
});

test('i appen på hjemmeskærmen: intet Safari-skridt, backup efter 30 dage, og browseren bedes passe på dataene @mobil', async ({ page }, testInfo) => {
    test.skip(!isIOSProject(testInfo), 'kun iPhone og iPad');
    await page.addInitScript(() => {
        Object.defineProperty(navigator, 'standalone', { value: true });
        window.__persistCalls = 0;
        Object.defineProperty(navigator, 'storage', { configurable: true, value: {
            persisted: async () => false,
            persist: async () => { window.__persistCalls++; return true; }
        }});
    });
    await page.goto('/index.html');
    await seedUserData(page, 8);
    await expect(page.locator('#ovNext')).not.toContainText('Safari');
    await expect(page.locator('#ovNext')).not.toContainText('Tag en backup');
    await expect(page.locator('#backupBanner')).toBeHidden();
    // Næste gang noget gemmes, spørges der - i appen siger Safari typisk ja. (Opsætningen ovenfor
    // gemte også tal og fik et svar; det glemmes her, så denne side selv spørger.)
    await page.evaluate(() => localStorage.removeItem('storagePersist'));
    await page.evaluate(() => localStorage.setItem('netWorthGoals', '[]'));
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('storagePersist')))).toMatchObject({ granted: true, installed: true });
    expect(await page.evaluate(() => window.__persistCalls)).toBe(1);
});

test('varig lagerplads: der spørges først, når der er tal at miste, kun én gang, og svaret huskes', async ({ page }) => {
    await page.addInitScript(() => {
        window.__persistCalls = 0;
        Object.defineProperty(navigator, 'storage', { configurable: true, value: {
            persisted: async () => false,
            persist: async () => { window.__persistCalls++; return false; }
        }});
    });
    await page.goto('/index.html');
    const calls = () => page.evaluate(() => window.__persistCalls);
    // Ingen tal endnu: et skift af tema gemmes, men der spørges ikke.
    await page.evaluate(() => localStorage.setItem('theme', 'light'));
    await page.waitForTimeout(100);
    expect(await calls()).toBe(0);
    expect(await page.evaluate(() => localStorage.getItem('storagePersist'))).toBeNull();

    // Første gang der gemmes tal, spørges der - og svaret huskes.
    await page.evaluate(() => localStorage.setItem('netWorthGoals', JSON.stringify([{id: 'g', name: 'Mål', metric: 'value', target: 200000, deadline: null}])));
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('storagePersist')))).toMatchObject({ granted: false, installed: false });
    await page.evaluate(() => localStorage.setItem('monthlyReminderOff', '1'));
    await page.waitForTimeout(100);
    expect(await calls()).toBe(1);

    // Efter genindlæsning spørges der ikke igen i en browserfane.
    await page.reload();
    await page.evaluate(() => localStorage.setItem('netWorthGoals', '[]'));
    await page.waitForTimeout(100);
    expect(await calls()).toBe(0);
});

test('Oversigt: de fire nøgletal kan vælges, et valgt kort bytter plads, og valget huskes', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        const nw = (date, value, pension, debt) => ({date, value, liquid: value - pension + debt, netCatKontanter: 50000, netCatAktier: value - pension - 50000 + debt, netCatPension: pension, netCatFrivaerdi: 0, netCatAndet: 0, debt});
        localStorage.setItem('netWorthHistory', JSON.stringify([nw('2025-09-30', 400000, 100000, 20000), nw('2026-08-31', 480000, 118000, 16000), nw('2026-09-30', 500000, 120000, 15000)]));
        localStorage.setItem('portfolioHistory', JSON.stringify([
            {date:'2025-09-30', portfolioValue:250000, stockValue:250000, cash:0, deposit:250000, traded:240000, dividend:0},
            {date:'2026-09-30', portfolioValue:300000, stockValue:300000, cash:0, deposit:20000, traded:20000, dividend:1500}
        ]));
    });
    await page.reload();
    const labels = () => page.locator('#ovKpis .stat .label').allTextContents();
    expect(await labels()).toEqual(['Nettoformue', 'Porteføljeværdi', 'Budget pr. måned', 'Stigning pr. måned']);

    await page.getByRole('button', { name: 'Tilpas oversigt' }).click();
    const dialog = page.getByRole('dialog', { name: 'Tilpas oversigt' });
    const slot = n => dialog.getByRole('button', { name: new RegExp(`^Kort ${n}:`) });
    /** Åbner en plads' liste og vælger et kort i den. */
    const pick = async (n, label) => {
        await slot(n).click();
        await dialog.getByRole('radiogroup', { name: `Vælg kort ${n}` }).getByRole('radio', { name: new RegExp(`^${label}`) }).click();
    };
    // Listen for kort 2: Porteføljeværdi er tydeligt markeret, de tre andre kort svagt med deres plads.
    await slot(2).click();
    const list = dialog.getByRole('radiogroup', { name: 'Vælg kort 2' });
    await expect(list.getByRole('radio', { checked: true })).toHaveText('Porteføljeværdi');
    await expect(list.locator('.card-option.is-current')).toHaveCount(1);
    await expect(list.locator('.card-option.is-used')).toHaveText(['NettoformueKort 1', 'Stigning pr. månedKort 4', 'Budget pr. månedKort 3']);
    await slot(2).click();                                                  // fold sammen igen
    await expect(list).toBeHidden();

    await pick(2, 'Pension');
    await expect(slot(2)).toHaveAccessibleName('Kort 2: Pension');
    await pick(3, 'Totalt afkast');
    await pick(4, 'Gæld');
    await pick(1, 'Gæld');                                                  // allerede på kort 4: de bytter
    await expect(slot(4)).toHaveAccessibleName('Kort 4: Nettoformue');
    await dialog.getByRole('button', { name: 'Gem' }).click();
    expect(await labels()).toEqual(['Gæld', 'Pension', 'Totalt afkast', 'Nettoformue']);

    // Tallene: gæld faldt (godt), pension steg, afkast = 300.000 - 270.000 kr. i indskud.
    await expect(page.locator('#ovDebt')).toHaveText('15.000 kr.');
    await expect(page.locator('#ovDebtSub')).toHaveText('−1.000 kr. siden 31. aug.');
    await expect(page.locator('#ovDebtSub')).toHaveClass(/is-up/);
    await expect(page.locator('#ovPension')).toHaveText('120.000 kr.');
    await expect(page.locator('#ovTotalReturn')).toHaveText('+30.000 kr.');
    await expect(page.locator('#ovTotalReturnSub')).toHaveText('+11,1 % af dine indskud');

    await page.reload();
    expect(await labels()).toEqual(['Gæld', 'Pension', 'Totalt afkast', 'Nettoformue']);
    // Knappen står kun på Oversigt.
    await page.evaluate(() => showSection('budget'));
    await expect(page.getByRole('button', { name: 'Tilpas oversigt' })).toBeHidden();
    await page.evaluate(() => showSection('overview'));
    await page.getByRole('button', { name: 'Tilpas oversigt' }).click();
    await dialog.getByRole('button', { name: 'Standard' }).click();
    expect(await labels()).toEqual(['Nettoformue', 'Porteføljeværdi', 'Budget pr. måned', 'Stigning pr. måned']);
});

test('Tilpas oversigt: kortene på siden kan skjules og flyttes, og Standard giver den gamle oversigt', async ({ page }) => {
    await page.goto('/index.html');
    const top = sel => page.locator(sel).evaluate(n => n.getBoundingClientRect().top);
    const width = sel => page.locator(sel).evaluate(n => n.getBoundingClientRect().width);
    const dialog = page.getByRole('dialog', { name: 'Tilpas oversigt' });
    const rows = () => dialog.locator('.ov-section-row .toggle-row span').allTextContents();

    await page.getByRole('button', { name: 'Tilpas oversigt' }).click();
    expect(await rows()).toEqual(['Nøgletal', 'Denne måned', 'Nettoformue over tid', 'Fordeling', 'Mine mål', 'Næste skridt', 'Værktøjer']);
    await expect(dialog.getByRole('button', { name: 'Flyt Nøgletal op' })).toBeDisabled();
    await dialog.getByRole('checkbox', { name: 'Mine mål' }).uncheck();
    await dialog.getByRole('checkbox', { name: 'Næste skridt' }).uncheck();
    for(let i = 0; i < 6; i++) await dialog.getByRole('button', { name: 'Flyt Værktøjer op' }).click();
    // Pilen beholder fokus; står kortet øverst, går fokus til pilen ned.
    await expect(dialog.getByRole('button', { name: 'Flyt Værktøjer ned' })).toBeFocused();
    expect(await rows()).toEqual(['Værktøjer', 'Nøgletal', 'Denne måned', 'Nettoformue over tid', 'Fordeling', 'Mine mål', 'Næste skridt']);
    await dialog.getByRole('button', { name: 'Gem' }).click();

    // Mine mål og Næste skridt er væk, Værktøjer står øverst, og grafen får hele bredden.
    await expect(page.locator('[data-ov-section="goals"]')).toBeHidden();
    await expect(page.locator('[data-ov-section="next"]')).toBeHidden();
    expect(await top('[data-ov-section="tools"]')).toBeLessThan(await top('#ovKpis'));
    expect(Math.abs(await width('[data-ov-section="chart"]') - await width('#ovKpis'))).toBeLessThanOrEqual(1);

    // Valget huskes, og i én kolonne (telefon) følger kortene rækkefølgen præcist.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    const order = await page.locator('[data-ov-section]:visible').evaluateAll(nodes =>
        nodes.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map(n => n.dataset.ovSection));
    expect(order).toEqual(['tools', 'kpis', 'chart', 'split']);

    // Det sidste viste kort kan ikke slås fra.
    await page.getByRole('button', { name: 'Tilpas oversigt' }).click();
    for(const name of ['Værktøjer', 'Nøgletal', 'Denne måned', 'Nettoformue over tid']) await dialog.getByRole('checkbox', { name }).uncheck();
    await expect(dialog.getByRole('checkbox', { name: 'Fordeling' })).toBeDisabled();

    // Standard: alle kort og den gamle rækkefølge (på telefon står grafen over nøgletallene).
    await dialog.getByRole('button', { name: 'Standard' }).click();
    await expect(page.locator('[data-ov-section="goals"]')).toBeVisible();
    expect(await top('[data-ov-section="chart"]')).toBeLessThan(await top('#ovKpis'));
    expect(await top('#ovKpis')).toBeLessThan(await top('[data-ov-section="tools"]'));
    expect(await page.evaluate(() => localStorage.getItem('overviewLayout'))).toBeNull();
});

test('Oversigt: hvert kort i vælgeren kan vises uden fejl, også uden data', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/index.html');
    const ids = await page.evaluate(() => Object.keys(OVERVIEW_CARDS));
    for(let i = 0; i < ids.length; i += 4){
        const four = ids.slice(i, i + 4);
        while(four.length < 4) four.push(ids.find(id => !four.includes(id)));
        await page.evaluate(four => { localStorage.setItem('overviewCards', JSON.stringify(four)); renderOverview(); }, four);
        expect(await page.locator('#ovKpis .stat').count()).toBe(4);
    }
    expect(errors).toEqual([]);
});

test('menuen: Oversigt øverst, så Værktøjer, Trackers (med Budget) og Hjælp, og Portefølje har sin egen side', async ({ page }) => {
    await page.goto('/index.html');
    const items = await page.locator('.side-nav > .nav-label, .side-nav > .nav-item:not([hidden])').evaluateAll(nodes =>
        nodes.map(n => n.classList.contains('nav-label') ? '# ' + n.textContent.trim() : [...n.childNodes].filter(c => c.nodeType === 3).map(c => c.textContent).join('').trim()));
    expect(items).toEqual(['Oversigt', '# Værktøjer', 'Investering', 'Bolig & lån', 'Lær', '# Trackers', 'Formue', 'Månedsoverblik', 'Portefølje', 'Budget',
        '# Hjælp', 'Indstillinger', 'Hjælp og spørgsmål', 'Nyt i Økonomis', 'Giv feedback', 'Privatliv']);
    await expect(page.locator('#navSubTools .nav-subitem')).toHaveText(['ASK vs. Aktiedepot', 'Aktiedepot: fast + månedligt', 'FIRE-beregner (4%-reglen)', 'Pension', 'Skattegrænse']);
    await expect(page.locator('#navSubLearn .nav-subitem')).toHaveText(['Tips & viden', 'Fundamental analyse', 'Teknisk analyse']);
    await expect(page.locator('.nav-group .nav-count')).toHaveText(['5', '3', '3']);

    await page.getByRole('button', { name: 'Portefølje', exact: true }).click();
    await expect(page.locator('#pageEyebrow')).toHaveText('Portefølje');
    await expect(page.locator('#pageTitle')).toHaveText('Porteføljetracker');
    await expect(page.locator('#ptEntryPanel')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Portefølje', exact: true })).toHaveClass(/active/);
    // Det gamle link fra Oversigtens værktøjskort åbner også siden.
    await page.getByRole('button', { name: 'Oversigt', exact: true }).click();
    await page.locator('.ov-tool', { hasText: 'Porteføljetracker' }).click();
    await expect(page.locator('#pageTitle')).toHaveText('Porteføljetracker');
    // Investeringsværktøjerne skifter stadig, og porteføljen skjules.
    await page.evaluate(() => showTool(5));
    await expect(page.locator('#tool5')).toBeVisible();
    await expect(page.locator('#ptEntryPanel')).toBeHidden();
});

test('Oversigt: FIRE-fremskridt måler den likvide formue mod 25 × årligt forbrug', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        localStorage.setItem('netWorthHistory', JSON.stringify([{date:'2026-09-30', value:900000, liquid:600000, netCatKontanter:100000, netCatAktier:500000, netCatPension:300000, netCatFrivaerdi:0, netCatAndet:0, debt:0}]));
        // 10.000 kr. i forbrug om måneden (opsparingen tæller ikke med) = 3.000.000 kr. i FIRE-tal.
        localStorage.setItem('budgetItems', JSON.stringify({catBolig:[{label:'Husleje', amount:10000}], catOpsparing:[{label:'Aktier', amount:2000}]}));
        localStorage.setItem('overviewCards', JSON.stringify(['fire', 'netWorth', 'budget', 'growth']));
    });
    await page.reload();
    await expect(page.locator('#ovKpis .stat .label').first()).toHaveText('FIRE-fremskridt');
    await expect(page.locator('#ovFire')).toHaveText('20 %');
    await expect(page.locator('#ovFireSub')).toHaveText('600.000 af 3.000.000 kr.');
    // Uden budget kan FIRE-tallet ikke regnes ud.
    await page.evaluate(() => { localStorage.removeItem('budgetItems'); location.reload(); });
    await expect(page.locator('#ovFireSub')).toHaveText('Kræver et budget med dit forbrug');
});

test('Månedsoverblik: Dit år i tal, årets bedste og værste måned, kurver og deling som billede', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/index.html');
    await page.evaluate(() => {
        const nw = (date, value) => ({date, value, liquid: value, netCatKontanter: value, netCatAktier: 0, netCatPension: 0, netCatFrivaerdi: 0, netCatAndet: 0, debt: 0});
        // 2026: jan +10.000, feb −5.000, apr +30.000 over to måneder (marts mangler).
        localStorage.setItem('netWorthHistory', JSON.stringify([nw('2025-12-31', 400000), nw('2026-01-31', 410000), nw('2026-02-28', 405000), nw('2026-04-30', 435000)]));
        localStorage.setItem('portfolioHistory', JSON.stringify([
            {date:'2025-12-31', portfolioValue:100000, deposit:100000, dividend:0},
            {date:'2026-04-30', portfolioValue:112000, deposit:6000, dividend:300}
        ]));
    });
    await page.reload();
    await page.evaluate(() => showSection('month'));

    // En måned: årets bedste og værste måned under nøgletallene, og mærket på den valgte måned.
    await expect(page.locator('#monthPeriod')).toHaveValue('4');
    await expect(page.locator('.year-colors-panel #monthBest .month-best-row')).toHaveText(['Bedste måned mar.–apr. (2 mdr.) +30.000 kr.', 'Værste måned februar −5.000 kr.']);
    await expect(page.locator('#monthRange')).toContainText('Årets bedste måned');
    await expect(page.locator('#yearPanel')).toBeHidden();
    // Hver kategori har en lille kurve.
    await expect(page.locator('#monthTableBody svg.spark').first()).toBeVisible();

    // Hele året: Dit år i tal.
    await page.locator('#monthPeriod').selectOption('0');
    const panel = page.locator('#yearPanel');
    await expect(panel).toBeVisible();
    await expect(panel.locator('.year-lead')).toHaveText('Din nettoformue steg 35.000 kr. (+8,8 %) i 2026.');
    await expect(panel).toContainText('Måneder med fremgang2 af 3');
    await expect(panel).toContainText('Porteføljens afkast+6.000 kr.');       // 12.000 kr. mere, heraf 6.000 kr. indskud
    await expect(page.locator('#monthBest')).toBeHidden();

    // Del som billede: en forhåndsvisning, uden beløb som udgangspunkt.
    await panel.getByRole('button', { name: 'Del som billede' }).click();
    const dialog = page.getByRole('dialog', { name: 'Del dit år' });
    await expect(dialog.getByRole('checkbox')).not.toBeChecked();
    await expect.poll(() => dialog.locator('img').evaluate(img => img.naturalWidth)).toBe(1080);
    await dialog.getByText('Vis beløb').click();
    await expect.poll(() => dialog.locator('img').evaluate(img => img.naturalWidth)).toBe(1080);
    expect(errors).toEqual([]);
});

test('Skattegrænse: plads til 27 %, skat over grænsen, dobbelt grænse for gifte, og tallene huskes', async ({ page }) => {
    await page.goto('/index.html');
    await page.getByRole('button', { name: 'Investering', exact: true }).click();
    await page.getByRole('button', { name: 'Skattegrænse', exact: true }).click();
    await expect(page.locator('#pageTitle')).toHaveText('Skattegrænse');
    const l27 = await page.evaluate(() => TAX_LIMIT_27);
    const kr = n => n.toLocaleString('da-DK') + ' kr.';

    await page.locator('#taxRealizedGains').fill('60000');
    await page.locator('#taxRealizedLosses').fill('10000');
    await page.locator('#taxDividends').fill('4000');
    await expect(page.locator('#taxIncomeTotal')).toHaveText('54.000 kr.');
    await expect(page.locator('#taxRoom')).toHaveText(kr(l27 - 54000));
    await expect(page.locator('#taxEstimate')).toHaveText('14.580 kr.');                 // 27 % af 54.000

    // Over grænsen: rød bjælke og 42 % af resten.
    await page.locator('#taxRealizedGains').fill(String(l27 + 16000));
    await expect(page.locator('#taxIncomeFill')).toHaveClass(/is-over/);
    await expect(page.locator('#taxIncomeNote')).toContainText(`${(10000).toLocaleString('da-DK')} kr. ligger over grænsen`);
    // Dobbelt grænse for gifte.
    await page.locator('#taxMarried').check();
    await expect(page.locator('#taxIncomeFill')).not.toHaveClass(/is-over/);

    await page.reload();
    await page.evaluate(() => showTool(7));
    await expect(page.locator('#taxRealizedGains')).toHaveValue(String(l27 + 16000));
    await expect(page.locator('#taxMarried')).toBeChecked();
    expect(await page.evaluate(() => BACKUP_KEYS.includes('taxTracker'))).toBe(true);
});

test('månedsstatus: ændringen siden sidst under hver saldo, og "Hent seneste tal" sætter felterne tilbage', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        localStorage.setItem('netWorthHistory', JSON.stringify([{date:'2026-08-31', value:300000, liquid:200000, netCatKontanter:50000, netCatAktier:150000, netCatPension:100000, netCatFrivaerdi:0, netCatAndet:0, debt:20000}]));
        localStorage.setItem('monthlyStatusLast', JSON.stringify({bank:45000, physical:0, depotCash:5000, stocks:150000, pension:100000, homeEquity:0, other:0, debt:20000}));
    });
    await page.reload();
    await page.evaluate(() => openMonthlyStatus('2026-09-30'));
    const dialog = page.getByRole('dialog', { name: 'Månedsstatus' });
    const bank = dialog.getByRole('textbox', { name: 'Bank- og opsparingskonti', exact: true });
    await expect(bank).toHaveValue('45000');
    await bank.fill('47400');
    await expect(dialog.locator('.status-diff').first()).toHaveText('+2.400 kr. siden sidst');
    await expect(dialog.locator('.status-diff').first()).toHaveClass(/is-up/);
    const debt = dialog.getByRole('textbox', { name: 'Gæld', exact: true });
    await debt.fill('18000');
    await expect(dialog.locator('.status-diff.is-up', { hasText: '−2.000 kr. siden sidst' })).toHaveCount(1);   // mindre gæld er godt
    await dialog.getByRole('button', { name: 'Hent seneste tal' }).click();
    await expect(bank).toHaveValue('45000');
    await expect(debt).toHaveValue('20000');
    await expect(dialog.locator('.status-diff:not(:empty)')).toHaveCount(0);

    // Et ufærdigt regnestykke giver en fejl under feltet; "Hent seneste tal" fjerner den igen.
    await bank.fill('47400+');
    await bank.press('Tab');
    await expect(dialog.locator('.range-hint')).toContainText('Kunne ikke regne det ud');
    await dialog.getByRole('button', { name: 'Hent seneste tal' }).click();
    await expect(bank).toHaveValue('45000');
    await expect(dialog.locator('.range-hint, .calc-hint')).toHaveCount(0);
});

test('månedsstatus: et regnestykke opdaterer "siden sidst" og opsummeringen mens man skriver, og Enter gemmer ikke', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        localStorage.setItem('netWorthHistory', JSON.stringify([{date:'2026-08-31', value:300000, liquid:200000, netCatKontanter:50000, netCatAktier:150000, netCatPension:100000, netCatFrivaerdi:0, netCatAndet:0, debt:20000}]));
        localStorage.setItem('monthlyStatusLast', JSON.stringify({bank:45000, physical:0, depotCash:5000, stocks:150000, pension:100000, homeEquity:0, other:0, debt:20000}));
    });
    await page.reload();
    await page.evaluate(() => openMonthlyStatus('2026-09-30'));
    const dialog = page.getByRole('dialog', { name: 'Månedsstatus' });
    const bank = dialog.getByRole('textbox', { name: 'Bank- og opsparingskonti', exact: true });
    const summary = dialog.locator('.status-summary');
    await expect(summary).toContainText('280.000 kr.');

    // Mens der står "30000+10000" (endnu ikke regnet ud), følger tallene med.
    await bank.fill('');
    await bank.pressSequentially('30000+10000');
    await expect(bank).toHaveValue('30000+10000');
    await expect(dialog.locator('.status-diff').first()).toHaveText('−5.000 kr. siden sidst');
    await expect(summary).toContainText('275.000 kr.');

    // Enter regner det ud og bliver i skemaet - også ved et almindeligt tal.
    await bank.press('Enter');
    await expect(bank).toHaveValue('40000');
    await expect(dialog).toBeVisible();
    await bank.press('Enter');
    await expect(dialog).toBeVisible();

    // Et ufærdigt regnestykke giver en advarsel: "Ret feltet" går tilbage til feltet...
    await bank.fill('');
    await bank.pressSequentially('40000+');
    await dialog.getByRole('button', { name: 'Gem i begge' }).click();
    const warning = page.getByRole('dialog', { name: 'Et regnestykke er ikke færdigt' });
    await expect(warning).toContainText('Bank- og opsparingskonti');
    await expect(warning.locator('.change-from')).toHaveText('40000+');
    await expect(warning.locator('.change-to')).toHaveText('40.000 kr.');
    await warning.getByRole('button', { name: 'Ret feltet' }).click();
    await expect(warning).toBeHidden();
    await expect(dialog).toBeVisible();
    await expect(bank).toBeFocused();
    await expect(dialog.locator('.range-hint')).toContainText('Kunne ikke regne det ud');

    // ... og "Gem alligevel" gemmer det sidste tal, der kunne regnes ud.
    await dialog.getByRole('button', { name: 'Gem i begge' }).click();
    await warning.getByRole('button', { name: 'Gem alligevel' }).click();
    await expect(dialog).toBeHidden();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('netWorthHistory')).find(h => h.date === '2026-09-30'));
    expect(saved).toMatchObject({netCatKontanter: 45000, value: 275000});
});

test('indstillinger: påmindelsen kan lægges i kalenderen som en .ics-fil', async ({ page }) => {
    await page.goto('/index.html');
    await openSettings(page, 'Påmindelser');
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Tilføj påmindelse til din kalender' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('okonomis-maanedsstatus.ics');
    const text = require('fs').readFileSync(await download.path(), 'utf8');
    expect(text).toContain('RRULE:FREQ=MONTHLY;BYMONTHDAY=-1');
    expect(text).toContain('SUMMARY:Gem din månedsstatus i Økonomis');
});

test('kodelås: slås til med en kode, låser ved åbning og efter 5 minutter væk, og slås fra igen', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-10-04T12:00:00') });
    await page.goto('/index.html');
    await page.evaluate(() => localStorage.setItem('netWorthHistory', JSON.stringify([{date:'2026-09-30', value:123456, liquid:123456, netCatKontanter:123456, netCatAktier:0, netCatPension:0, netCatFrivaerdi:0, netCatAndet:0, debt:0}])));
    await page.reload();

    // Slå til i indstillingerne.
    await openSettings(page, 'Kodelås');
    await page.getByRole('button', { name: 'Slå kodelås til' }).click();
    const codeDialog = page.getByRole('dialog', { name: 'Vælg en kode' });
    await codeDialog.getByLabel('Kode', { exact: true }).fill('12');
    await codeDialog.getByLabel('Gentag koden').fill('12');
    await codeDialog.getByRole('button', { name: 'Gem kode' }).click();
    await expect(codeDialog).toContainText('Koden skal være 4 cifre.');
    await codeDialog.getByLabel('Kode', { exact: true }).fill('1234');
    await codeDialog.getByLabel('Gentag koden').fill('1234');
    await codeDialog.getByRole('button', { name: 'Gem kode' }).click();
    await expect(page.locator('#lockSettings')).toContainText('Kodelåsen er slået til.');
    expect(await page.evaluate(() => localStorage.getItem('appLock'))).not.toContain('1234');   // kun et hash gemmes

    // Låst ved åbning: siden er skjult, og koden tastes på tastaturet på skærmen som fire prikker,
    // der tjekkes, så snart de er fyldt.
    await page.reload();
    const lock = page.locator('#lockScreen');
    await expect(lock).toBeVisible();
    await expect(page.locator('.page-shell')).toBeHidden();
    const dots = page.locator('#lockDots .lock-dot');
    const filled = page.locator('#lockDots .lock-dot.is-filled');
    const tap = async code => { for(const d of code) await page.locator('#lockKeypad').getByRole('button', { name: d, exact: true }).click(); };
    await expect(dots).toHaveCount(4);
    await expect(page.getByRole('button', { name: 'Lås op' })).toBeHidden();
    await tap('12');
    await expect(filled).toHaveCount(2);
    await tap('00');
    await expect(page.locator('#lockError')).toHaveText('Forkert kode. Prøv igen.');
    await expect(filled).toHaveCount(0);
    await tap('19');
    await page.locator('#lockKeypad').getByRole('button', { name: 'Slet' }).click();
    await expect(filled).toHaveCount(1);
    await tap('234');
    await expect(lock).toBeHidden();
    await expect(page.locator('#ovNetWorth')).toHaveText('123.456 kr.');

    // Efter mere end 5 minutter væk låses den igen.
    const setVisibility = state => page.evaluate(s => {
        Object.defineProperty(document, 'visibilityState', { value: s, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
    }, state);
    await setVisibility('hidden');
    await page.clock.fastForward('04:00');
    await setVisibility('visible');
    await expect(lock).toBeHidden();                   // 4 minutter: stadig åben
    await setVisibility('hidden');
    await page.clock.fastForward('06:00');
    await setVisibility('visible');
    await expect(lock).toBeVisible();
    await page.keyboard.type('1234');                  // på en computer kan koden også skrives
    await expect(lock).toBeHidden();

    // Slå fra kræver koden.
    await openSettings(page, 'Kodelås');
    await page.getByRole('button', { name: 'Slå kodelås fra' }).click();
    const off = page.getByRole('dialog', { name: 'Slå kodelåsen fra' });
    await off.getByLabel('Din nuværende kode').fill('9999');
    await off.getByRole('button', { name: 'Slå fra' }).click();
    await expect(off).toContainText('Forkert kode.');
    await off.getByLabel('Din nuværende kode').fill('1234');
    await off.getByRole('button', { name: 'Slå fra' }).click();
    await expect(page.getByRole('button', { name: 'Slå kodelås til' })).toBeVisible();
    await page.reload();
    await expect(lock).toBeHidden();
});

test('kodelås: en kode fra før prikkerne bruger "Lås op" én gang, og derefter kendes længden', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(async () => {
        const salt = crypto.getRandomValues(new Uint8Array(16));
        localStorage.setItem('appLock', JSON.stringify({hash: await hashLockCode('56789', salt), salt: btoa(String.fromCharCode(...salt))}));
    });
    await page.reload();
    const dots = page.locator('#lockDots .lock-dot');
    const tap = async code => { for(const d of code) await page.locator('#lockKeypad').getByRole('button', { name: d, exact: true }).click(); };
    await expect(dots).toHaveCount(4);
    await tap('5678');
    await expect(page.locator('#lockScreen')).toBeVisible();        // længden kendes ikke: intet automatisk tjek
    await tap('9');
    await expect(dots).toHaveCount(5);
    await page.getByRole('button', { name: 'Lås op' }).click();
    await expect(page.locator('#lockScreen')).toBeHidden();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('appLock')).digits)).toBe(5);

    // Næste gang: fem prikker, ingen knap, og koden tjekkes, når de er fyldt.
    await page.reload();
    await expect(dots).toHaveCount(5);
    await expect(page.getByRole('button', { name: 'Lås op' })).toBeHidden();
    await tap('56789');
    await expect(page.locator('#lockScreen')).toBeHidden();
});

test('kodelås: taltastaturet passer på skærmen uden at rulle og låser op ved fjerde ciffer @mobil', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(async () => {
        const salt = crypto.getRandomValues(new Uint8Array(16));
        localStorage.setItem('appLock', JSON.stringify({hash: await hashLockCode('2580', salt), salt: btoa(String.fromCharCode(...salt)), digits: 4}));
    });
    await page.reload();
    const lock = page.locator('#lockScreen');
    await expect(lock).toBeVisible();
    expect(await lock.evaluate(s => s.scrollHeight <= s.clientHeight + 1)).toBe(true);
    await expect(page.getByRole('button', { name: 'Glemt koden?' })).toBeInViewport();
    for(const d of '2580') await page.locator('#lockKeypad').getByRole('button', { name: d, exact: true }).click();
    await expect(lock).toBeHidden();
});

test('kodelås: "Glemt koden?" sletter dataene på enheden og fjerner låsen', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(async () => {
        localStorage.setItem('budgetItems', JSON.stringify({catBolig:[{label:'Husleje', amount:9000}]}));
        const salt = crypto.getRandomValues(new Uint8Array(16));
        localStorage.setItem('appLock', JSON.stringify({hash: await hashLockCode('4321', salt), salt: btoa(String.fromCharCode(...salt))}));
    });
    await page.reload();
    await expect(page.locator('#lockScreen')).toBeVisible();
    await page.getByRole('button', { name: 'Glemt koden?' }).click();
    await page.getByRole('dialog', { name: 'Glemt koden?' }).getByRole('button', { name: 'Slet data og fjern koden' }).click();
    await expect(page.locator('#lockScreen')).toBeHidden();
    expect(await page.evaluate(() => [localStorage.getItem('appLock'), localStorage.getItem('budgetItems')])).toEqual([null, null]);
});

test('kodelås: Face ID eller fingeraftryk spørges automatisk, og ellers står koden klar', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'en virtuel Face ID/fingeraftryk-læser findes kun i Chromium');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    const {authenticatorId} = await cdp.send('WebAuthn.addVirtualAuthenticator', {options: {
        protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true,
        isUserVerified: true, automaticPresenceSimulation: true
    }});
    await page.goto('/index.html');
    await page.evaluate(async () => {
        const salt = crypto.getRandomValues(new Uint8Array(16));
        localStorage.setItem('appLock', JSON.stringify({hash: await hashLockCode('4321', salt), salt: btoa(String.fromCharCode(...salt))}));
        await toggleBiometric(true);
    });
    expect(await page.evaluate(() => !!JSON.parse(localStorage.getItem('appLock')).credentialId)).toBe(true);

    // Ved åbning låses der op med det samme - uden at trykke på noget.
    await page.reload();
    await expect(page.locator('#lockScreen')).toBeHidden();

    // Lykkes det ikke, bliver siden låst med tastaturet klar og knappen til at prøve igen - uden fejlbesked.
    await cdp.send('WebAuthn.setUserVerified', {authenticatorId, isUserVerified: false});
    await page.reload();
    await expect(page.locator('#lockScreen')).toBeVisible();
    await expect(page.locator('#lockKeypad')).toBeVisible();
    await expect(page.locator('#lockError')).toHaveText('');
    await expect(page.getByRole('button', { name: 'Brug Face ID eller fingeraftryk' })).toBeVisible();
    for(const d of '4321') await page.locator('#lockKeypad').getByRole('button', { name: d, exact: true }).click();
    await page.getByRole('button', { name: 'Lås op' }).click();
    await expect(page.locator('#lockScreen')).toBeHidden();
});

test('backup: en hentet fil med alle enhedens tal tæller som backup, men ikke hvis enheden har mere', async ({ page }, testInfo) => {
    const fs = require('fs');
    const day = 24 * 60 * 60 * 1000;
    const nw = (date, value) => ({date, value, liquid:value, netCatKontanter:value, netCatAktier:0, netCatPension:0, netCatFrivaerdi:0, netCatAndet:0, debt:0});
    const writeFile = (name, exportedAt) => {
        const path = testInfo.outputPath(name);
        fs.writeFileSync(path, JSON.stringify({format:'okonomivaerktoejer', version:2, exportedAt, device:'Mac',
            times:{netWorthHistory: exportedAt - day, budgetItems: exportedAt - day}, settings:{},
            netWorthHistory:[nw('2026-08-31', 200000), nw('2026-09-30', 210000)],
            budgetItems:{catBolig:[{label:'Husleje', amount:9500}]}}));
        return path;
    };
    const lastBackup = () => page.evaluate(() => localStorage.getItem('lastBackupAt'));

    // Telefonen har ingen tal af sine egne: filen fra computeren dækker alt.
    await page.goto('/index.html');
    const savedAt = Date.now() - 2 * day;
    await page.locator('#settingsBtn').click();
    await page.locator('#allDataUpload').setInputFiles(writeFile('fra-computeren.json', savedAt));
    await page.getByRole('dialog', { name: 'Hent data fra fil' }).getByRole('button', { name: 'Hent og flet' }).click();
    await expect(page.locator('.toast')).toContainText('hentet og flettet');
    expect(await lastBackup()).toBe(String(savedAt));

    // En nyere fil med de samme tal: intet at hente, men den tæller - og vises med det samme.
    const newerAt = Date.now() - day;
    await page.locator('#settingsBtn').click();
    await page.locator('#allDataUpload').setInputFiles(writeFile('nyere.json', newerAt));
    const already = page.getByRole('dialog', { name: 'Allerede opdateret' });
    await expect(already).toBeVisible();
    expect(await lastBackup()).toBe(String(newerAt));
    await expect(page.locator('#backupStatus')).toContainText('(i går)');
    await already.getByRole('button', { name: 'Luk' }).click();

    // Har telefonen noget, filen ikke har (her et mål), er det ikke sikret - "seneste backup" står stille.
    await page.evaluate(() => localStorage.setItem('netWorthGoals', JSON.stringify([{id:'g1', name:'Kun på telefonen', metric:'value', target:1000000, deadline:null}])));
    await page.locator('#allDataUpload').setInputFiles(writeFile('nyest.json', Date.now() - 60 * 60 * 1000));
    await expect(page.getByRole('dialog', { name: 'Allerede opdateret' })).toBeVisible();
    expect(await lastBackup()).toBe(String(newerAt));
});

test('Fordeling: procenterne passer til søjlen, også når et ældre datapunkts formue ikke er summen af kategorierne', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => localStorage.setItem('netWorthHistory', JSON.stringify([
        {date:'2026-08-31', value:500000, liquid:400000, netCatKontanter:100000, netCatAktier:300000, netCatPension:0, netCatFrivaerdi:0, netCatAndet:0, debt:0}
    ])));
    await page.reload();
    await expect(page.locator('#ovSplit .ov-split-item strong')).toHaveText(['75 %', '25 %']);
});

test('bundmenu: et tryk åbner arket uden fokus på et punkt (ingen grøn ramme), mens tastaturet flytter fokus som før @mobil', async ({ page }) => {
    await page.goto('/index.html');
    const phone = await page.evaluate(() => window.innerWidth <= 640);
    test.skip(!phone, 'bundmenuen findes kun på telefoner');
    const tools = page.getByRole('navigation', { name: 'Bundmenu' }).getByRole('button', { name: 'Værktøjer', exact: true });
    const sheet = page.getByRole('dialog', { name: 'Værktøjer' });
    const focused = () => page.evaluate(() => {
        const a = document.activeElement;
        return a.id || a.dataset?.tab || (a.classList.contains('nav-sheet-item') ? 'item' : a.tagName);
    });

    // Et tryk: fokus på selve arket, ikke på et punkt - og ikke tilbage på fanen bagefter.
    await tools.click();
    await expect(sheet).toBeVisible();
    expect(await focused()).toBe('navSheet');
    await sheet.getByRole('button', { name: 'Luk' }).click();
    await expect(sheet).toBeHidden();
    expect(await focused()).not.toBe('tools');

    // Tastaturet: fokus på et punkt i arket og tilbage på fanen, når det lukkes.
    await tools.focus();
    await page.keyboard.press('Enter');
    await expect(sheet).toBeVisible();
    expect(await focused()).toBe('item');
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    expect(await focused()).toBe('tools');
});

test('bundmenu på telefoner: Oversigt, Trackers, + Status, Værktøjer og Mere @mobil', async ({ page }) => {
    await page.goto('/index.html');
    const phone = await page.evaluate(() => window.innerWidth <= 640);
    test.skip(!phone, 'bundmenuen findes kun på telefoner');
    const bar = page.getByRole('navigation', { name: 'Bundmenu' });
    const tab = name => bar.getByRole('button', { name, exact: true });
    await expect(bar).toBeVisible();
    await expect(page.getByRole('button', { name: 'Åbn menu' })).toBeHidden();
    await expect(page.locator('.app-header .monthly-status-btn')).toBeHidden();
    await expect(tab('Oversigt')).toHaveAttribute('aria-current', 'page');

    // Værktøjer: et ark med alle værktøjer i de tre grupper; et valg åbner værktøjet og lukker arket.
    await tab('Værktøjer').click();
    const sheet = page.getByRole('dialog', { name: 'Værktøjer' });
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('.nav-sheet-label')).toHaveText(['Investering', 'Bolig & lån', 'Lær']);
    await expect(sheet.locator('.nav-sheet-item')).toHaveCount(11);
    await sheet.getByRole('button', { name: 'Skattegrænse' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.locator('#pageTitle')).toHaveText('Skattegrænse');
    await expect(tab('Værktøjer')).toHaveAttribute('aria-current', 'page');
    await tab('Værktøjer').click();
    await expect(sheet.getByRole('button', { name: 'Skattegrænse' })).toHaveAttribute('aria-current', 'page');
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();

    // Trackers: et ark med de fire trackers, Budget sidst.
    await tab('Trackers').click();
    const trackers = page.getByRole('dialog', { name: 'Trackers' });
    await expect(trackers.locator('.nav-sheet-item')).toHaveText(['Formuetracker', 'Porteføljetracker', 'Månedsoverblik', 'Budget']);
    await trackers.getByRole('button', { name: 'Porteføljetracker' }).click();
    await expect(trackers).toBeHidden();
    await expect(page.locator('#pageTitle')).toHaveText('Porteføljetracker');
    await expect(tab('Trackers')).toHaveAttribute('aria-current', 'page');
    await tab('Trackers').click();
    await expect(trackers.getByRole('button', { name: 'Porteføljetracker' })).toHaveAttribute('aria-current', 'page');
    await trackers.getByRole('button', { name: 'Månedsoverblik' }).click();
    await expect(page.locator('#pageTitle')).toHaveText('Måned for måned');
    await tab('Trackers').click();
    await trackers.getByRole('button', { name: 'Budget' }).click();
    await expect(trackers).toBeHidden();
    await expect(page.locator('#pageTitle')).toHaveText('Dit budget');
    await expect(tab('Trackers')).toHaveAttribute('aria-current', 'page');
    await expect(tab('Værktøjer')).not.toHaveAttribute('aria-current', 'page');

    // Mere: indstillinger, hjælp (og feedback, når den er sat op).
    await tab('Mere').click();
    const more = page.getByRole('dialog', { name: 'Mere' });
    await expect(more.locator('.nav-sheet-item').first()).toHaveText('Indstillinger');
    await more.getByRole('button', { name: 'Indstillinger' }).click();
    await expect(page.getByRole('dialog', { name: 'Indstillinger' })).toBeVisible();
    await page.keyboard.press('Escape');

    // + Status åbner månedsstatus.
    await bar.getByRole('button', { name: /Status/ }).click();
    await expect(page.getByRole('dialog', { name: 'Månedsstatus' })).toBeVisible();
    await page.keyboard.press('Escape');

    // Mens man skriver i et felt, er bundmenuen væk (tastaturet ligger dér).
    await page.evaluate(() => showSection('formue'));
    await page.locator('#wealthAge').focus();
    await expect(bar).toBeHidden();
    await page.locator('#wealthAge').blur();
    await expect(bar).toBeVisible();

    // Det nederste indhold kan rulles fri af bundmenuen.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const lastBottom = await page.evaluate(() => {
        const panels = [...document.querySelectorAll('#section-formue .panel')].filter(p => p.offsetParent);
        return panels[panels.length - 1].getBoundingClientRect().bottom;
    });
    const barTop = (await bar.boundingBox()).y;
    expect(lastBottom).toBeLessThanOrEqual(barTop);
});

test('bundmenuen vises ikke på computer', async ({ page }) => {
    await page.goto('/index.html');
    await expect(page.getByRole('navigation', { name: 'Bundmenu' })).toBeHidden();
    await expect(page.locator('.app-header .monthly-status-btn')).toBeVisible();
});

test('skjul beløb: øjet slører beløb, felter og grafernes beløbsakse, huskes og kan slås fra igen', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        const nw = (date, value) => ({date, value, liquid:value, netCatKontanter:value / 2, netCatAktier:value / 2, netCatPension:0, netCatFrivaerdi:0, netCatAndet:0, debt:0});
        localStorage.setItem('netWorthHistory', JSON.stringify([nw('2026-07-31', 500000), nw('2026-08-31', 520000)]));
    });
    await page.reload();
    const btn = page.getByRole('button', { name: 'Skjul beløb' });
    const blurred = sel => page.locator(sel).evaluate(n => getComputedStyle(n).filter !== 'none');
    const historyAxis = () => page.evaluate(() => {
        const chart = Chart.getChart(document.getElementById('netWorthHistoryChart'));
        return [chart.options.scales.y.ticks.display, chart.options.plugins.tooltip.enabled];
    });
    expect(await blurred('#ovNetWorth')).toBe(false);

    await btn.click();
    await expect(page.getByRole('button', { name: 'Vis beløb' })).toHaveAttribute('aria-pressed', 'true');
    expect(await blurred('#ovNetWorth')).toBe(true);
    expect(await blurred('#ovNetWorthSub')).toBe(true);          // "+20.000 kr. siden 31. jul."
    expect(await blurred('#pageSub')).toBe(false);               // datoen for seneste månedsstatus kan ses
    await page.evaluate(() => showSection('formue'));
    expect(await historyAxis()).toEqual([false, false]);
    // Beløbsfelter sløres (kun tallet), procentfelter ikke.
    await expect(page.locator('#netCatKontanter')).toHaveAttribute('data-amount', '');
    await expect(page.locator('#yearlyReturnNumber')).not.toHaveAttribute('data-amount', '');
    // Indhold, der tegnes, mens beløbene er skjult, sløres også.
    await page.evaluate(() => { document.getElementById('pageSub').textContent = 'Ny tekst med 12.500 kr.'; });
    await expect(page.locator('#pageSub')).toHaveClass(/has-amount/);

    // Valget huskes på enheden.
    await page.reload();
    await expect(page.getByRole('button', { name: 'Vis beløb' })).toBeVisible();
    expect(await blurred('#ovNetWorth')).toBe(true);
    await page.evaluate(() => showSection('formue'));
    expect(await historyAxis()).toEqual([false, false]);

    await page.getByRole('button', { name: 'Vis beløb' }).click();
    expect(await blurred('#ovNetWorth')).toBe(false);
    expect(await historyAxis()).toEqual([true, true]);
    expect(await page.evaluate(() => localStorage.getItem('hideAmounts'))).toBeNull();
});

test('skjul beløb: "Start altid med beløbene skjult" skjuler dem ved hver åbning og efter mere end 5 minutter væk @mobil', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-21T12:00:00') });
    await page.goto('/index.html');
    await page.evaluate(() => {
        localStorage.setItem('hasSeenIntroBanner', 'true');
        localStorage.setItem('netWorthHistory', JSON.stringify([{date:'2026-11-30', value:520000, liquid:520000, netCatKontanter:520000, netCatAktier:0, netCatPension:0, netCatFrivaerdi:0, netCatAndet:0, debt:0}]));
    });
    await page.reload();
    const html = page.locator('html');
    const hidden = async on => on ? expect(html).toHaveClass(/amounts-hidden/) : expect(html).not.toHaveClass(/amounts-hidden/);
    const stored = key => page.evaluate(k => localStorage.getItem(k), key);
    const leaveOrReturn = state => page.evaluate(state => {
        Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
    }, state);
    const awayFor = async time => { await leaveOrReturn('hidden'); await page.clock.fastForward(time); await leaveOrReturn('visible'); };

    // Slået fra (standard): øjets valg gælder, og man kan være væk uden at noget ændres.
    await hidden(false);
    await awayFor('10:00');
    await hidden(false);

    // Slået til ændrer det ikke på det, man ser nu - men næste gang appen åbnes, er beløbene skjult.
    await page.evaluate(() => toggleSettings(true, 'look'));
    const toggle = page.getByLabel('Start altid med beløbene skjult');
    await expect(toggle).not.toBeChecked();
    await toggle.check();
    await hidden(false);
    await page.reload();
    await hidden(true);
    expect(await page.locator('#ovNetWorth').evaluate(n => getComputedStyle(n).filter)).toContain('blur');

    // Øjet viser dem, men kun til appen åbnes igen.
    await page.getByRole('button', { name: 'Vis beløb' }).click();
    await hidden(false);
    await page.reload();
    await hidden(true);

    // Appen fortsætter, hvor man slap: skjult, mens man er væk, og stadig skjult efter mere end 5 minutter.
    await page.getByRole('button', { name: 'Vis beløb' }).click();
    await leaveOrReturn('hidden');
    await hidden(true);
    await page.clock.fastForward('02:00');
    await leaveOrReturn('visible');
    await hidden(false);                                    // kun væk i 2 minutter
    await awayFor('05:01');
    await hidden(true);
    await expect(page.getByRole('button', { name: 'Vis beløb' })).toHaveAttribute('aria-pressed', 'true');
    expect(await stored('hideAmounts')).toBeNull();         // det er ikke øjets valg, der er ændret

    // Har man selv skjult beløbene, vises de ikke, bare fordi man er hurtigt tilbage.
    await awayFor('00:10');
    await hidden(true);

    // Slået fra igen husker appen øjets valg som før.
    await page.getByRole('button', { name: 'Vis beløb' }).click();
    await page.evaluate(() => toggleSettings(true, 'look'));
    await expect(toggle).toBeChecked();
    await toggle.uncheck();
    expect(await stored('hideAmountsOnStart')).toBe('0');
    await page.reload();
    await hidden(false);
});

test('arkene i bundmenuen kan trækkes ned for at lukke, og et kort træk glider tilbage @mobil', async ({ page }) => {
    await page.goto('/index.html');
    const phone = await page.evaluate(() => window.innerWidth <= 640);
    test.skip(!phone, 'bundmenuen findes kun på telefoner');
    const bar = page.getByRole('navigation', { name: 'Bundmenu' });
    const sheet = page.locator('#navSheet');
    /** Trækker lodret fra et punkt med et antal pixels i små skridt. */
    const drag = async (x, y, dy) => {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x, y + dy, { steps: 8 });
        await page.mouse.up();
    };

    // Et kort træk: arket bliver og glider på plads igen.
    await bar.getByRole('button', { name: 'Trackers', exact: true }).click();
    await expect(sheet).toBeVisible();
    const item = await sheet.getByRole('button', { name: 'Porteføljetracker' }).boundingBox();
    await drag(item.x + 40, item.y + item.height / 2, 25);
    await expect(sheet).toBeVisible();
    await expect.poll(() => sheet.evaluate(s => s.style.transform)).toBe('');

    // Et langt træk, der starter på et punkt, lukker arket uden at åbne punktet.
    await drag(item.x + 40, item.y + item.height / 2, 220);
    await expect(sheet).toBeHidden();
    await expect(page.locator('#pageTitle')).toHaveText('Din økonomi');

    // Et almindeligt tryk virker stadig.
    await bar.getByRole('button', { name: 'Trackers', exact: true }).click();
    await sheet.getByRole('button', { name: 'Porteføljetracker' }).click();
    await expect(page.locator('#pageTitle')).toHaveText('Porteføljetracker');

    // Når musen slippes et sted, hvor arket ikke hører det, hænger trækket ikke fast:
    // næste bevægelse uden knappen nede slutter det, og arket følger ikke længere musen.
    await bar.getByRole('button', { name: 'Trackers', exact: true }).click();
    const stuck = await sheet.evaluate(s => {
        const item = s.querySelector('.nav-sheet-item');
        const r = item.getBoundingClientRect();
        const ev = (type, y, buttons) => item.dispatchEvent(new PointerEvent(type, {bubbles: true, isPrimary: true, pointerId: 7, pointerType: 'mouse', button: 0, buttons, clientX: r.x + 20, clientY: y}));
        ev('pointerdown', r.y + 10, 1);
        ev('pointermove', r.y + 40, 1);
        const during = s.style.transform;
        ev('pointermove', r.y + 60, 0);     // sluppet, men pointerup kom aldrig
        ev('pointermove', r.y + 200, 0);    // musen flyttes videre
        return {during, after: s.style.transform, dragging: s.classList.contains('is-dragging')};
    });
    expect(stuck.during).toBe('translateY(30px)');
    expect(stuck.dragging).toBe(false);
    expect(stuck.after).not.toBe('translateY(190px)');
    await expect.poll(() => sheet.evaluate(s => s.style.transform)).toBe('');
    await page.keyboard.press('Escape');

    // Værktøjer: håndtaget i toppen kan altid trækkes, også når listen skal rulle.
    await bar.getByRole('button', { name: 'Værktøjer', exact: true }).click();
    const grip = await sheet.locator('.nav-sheet-grip').boundingBox();
    await drag(grip.x + grip.width / 2, grip.y + 2, 400);
    await expect(sheet).toBeHidden();
});

test.describe('ny version', () => {
    // Uden service worker, så testen selv kan svare med en "nyere" index.html.
    test.use({ serviceWorkers: 'block' });

    test('"Ny version klar": vises, når der ligger en nyere side, kun én gang, og Genindlæs henter den', async ({ page }) => {
        await page.goto('/index.html');
        const current = await page.evaluate(() => APP_VERSION);
        expect(current).toMatch(/^[0-9a-f]{8}$/);
        // Samme version: ingen besked.
        expect(await page.evaluate(() => checkForNewVersion())).toBe(false);
        await expect(page.locator('.toast', { hasText: 'ny version er klar' })).toHaveCount(0);

        // Der lægges en ny version ud.
        await page.route('**/index.html', async route => {
            const response = await route.fetch();
            const html = (await response.text()).replace(/(<meta name="app-version" content=")[0-9a-f]+/, '$1ffffffff');
            await route.fulfill({ response, body: html });
        });
        expect(await page.evaluate(() => checkForNewVersion())).toBe(true);
        const toast = page.locator('.toast', { hasText: 'En ny version er klar.' });
        await expect(toast).toBeVisible();
        await page.waitForTimeout(5500);     // en almindelig besked ville være væk nu
        await expect(toast).toBeVisible();
        // Den samme nye version giver ikke en besked mere.
        expect(await page.evaluate(() => checkForNewVersion())).toBe(false);
        await expect(toast).toHaveCount(1);

        await toast.getByRole('button', { name: 'Genindlæs' }).click();
        await expect.poll(() => page.evaluate(() => typeof APP_VERSION !== 'undefined' && APP_VERSION)).toBe('ffffffff');
        await expect(page.locator('.toast', { hasText: 'ny version er klar' })).toHaveCount(0);
    });

    test('"Ny version klar" kan lukkes med krydset og kommer ikke igen for samme version', async ({ page }) => {
        await page.goto('/index.html');
        await page.route('**/index.html', async route => {
            const response = await route.fetch();
            await route.fulfill({ response, body: (await response.text()).replace(/(<meta name="app-version" content=")[0-9a-f]+/, '$1eeeeeee') });
        });
        await page.evaluate(() => checkForNewVersion());
        const toast = page.locator('.toast', { hasText: 'ny version er klar' });
        await toast.getByRole('button', { name: 'Luk' }).click();
        await expect(toast).toHaveCount(0);
        expect(await page.evaluate(() => checkForNewVersion())).toBe(false);
        await expect(toast).toHaveCount(0);
    });
});

test('privatliv: siden åbner fra menuen, følger temaet og henter intet fra andre servere', async ({ page }) => {
    const external = [];
    page.on('request', r => { if(!r.url().startsWith('http://localhost')) external.push(r.url()); });
    await page.goto('/index.html');
    await page.evaluate(() => localStorage.setItem('theme', 'light'));
    await page.getByRole('link', { name: 'Privatliv' }).click();
    await expect(page).toHaveURL(/privatliv\.html$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Privatliv');
    await expect(page.locator('.legal-summary')).toContainText('Dine tal bliver på din egen enhed.');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
    await page.getByRole('link', { name: 'Tilbage til Økonomis' }).click();
    await expect(page.locator('#pageTitle')).toHaveText('Din økonomi');
    expect(external).toEqual([]);
});

test('skrifttyperne og Chart.js hentes fra siden selv, og siden bruger dem', async ({ page }) => {
    const external = [];
    page.on('request', r => { if(!r.url().startsWith('http://localhost')) external.push(r.url()); });
    await page.goto('/index.html');
    await page.evaluate(() => document.fonts.ready);
    // Hver skrift og vægt, siden bruger, findes som en fil på siden (og er hentet på forhånd).
    const fonts = await page.evaluate(async () => {
        const loads = async spec => (await document.fonts.load(spec)).map(f => f.family + ' ' + f.weight);
        return {
            faces: [...await loads('600 20px Newsreader'), ...await loads('500 16px Manrope'),
                ...await loads('400 13px "IBM Plex Mono"'), ...await loads('500 13px "IBM Plex Mono"'), ...await loads('600 13px "IBM Plex Mono"')],
            preloaded: performance.getEntriesByType('resource').map(r => r.name).filter(n => n.includes('/fonts/')).length
        };
    });
    expect(fonts.faces).toEqual(['Newsreader 400 600', 'Manrope 400 700', 'IBM Plex Mono 400', 'IBM Plex Mono 500', 'IBM Plex Mono 600']);
    expect(fonts.preloaded).toBe(5);
    expect(await page.evaluate(() => typeof Chart)).toBe('function');
    expect(external).toEqual([]);
});

test('404: en adresse, der ikke findes, viser en side med vej tilbage til appen', async ({ page }) => {
    const response = await page.goto('/findes/ikke');
    expect(response.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Siden findes ikke');
    await page.getByRole('link', { name: 'Gå til Økonomis' }).click();
    await expect(page.locator('#pageTitle')).toHaveText('Din økonomi');
});

test('tastaturgenveje: 1-8 skifter side, N, B og ?, men aldrig når man skriver i et felt, i en dialog eller med Cmd/Ctrl', async ({ page }) => {
    await page.goto('/index.html');
    const title = page.locator('#pageTitle');
    const section = () => page.evaluate(() => document.body.dataset.section);

    for(const [key, expected] of [['5', 'formue'], ['2', 'tools'], ['3', 'housing'], ['4', 'learn'], ['6', 'month'], ['7', 'portfolio'], ['8', 'budget'], ['1', 'overview']]){
        await page.keyboard.press(key);
        expect(await section(), `tast ${key}`).toBe(expected);
    }

    // Et tal i et felt bliver skrevet i feltet - siden skifter ikke.
    await page.keyboard.press('5');
    const field = page.getByLabel('Kontanter & opsparingskonti', { exact: true });
    await field.fill('');
    await field.pressSequentially('1234');
    await expect(field).toHaveValue('1234');
    expect(await section()).toBe('formue');
    await field.press('n');
    await expect(page.getByRole('dialog', { name: 'Månedsstatus' })).toHaveCount(0);
    await field.blur();

    // Cmd/Ctrl + tal er browserens egen genvej (skift fane) og røres ikke.
    await page.keyboard.press('ControlOrMeta+1');
    expect(await section()).toBe('formue');

    // N åbner månedsstatus; i dialogen skifter tal ikke side bag den.
    await page.keyboard.press('n');
    const dialog = page.getByRole('dialog', { name: 'Månedsstatus' });
    await expect(dialog).toBeVisible();
    await page.evaluate(() => document.activeElement.blur());
    await page.keyboard.press('1');
    expect(await section()).toBe('formue');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // B skjuler og viser beløbene.
    await page.keyboard.press('b');
    await expect(page.locator('html')).toHaveClass(/amounts-hidden/);
    await page.keyboard.press('b');
    await expect(page.locator('html')).not.toHaveClass(/amounts-hidden/);

    // ? viser oversigten.
    await page.keyboard.press('?');
    const help = page.getByRole('dialog', { name: 'Tastaturgenveje' });
    await expect(help).toBeVisible();
    await expect(help.locator('kbd')).toHaveText(['1', '2', '3', '4', '5', '6', '7', '8', 'N', 'B', '?', '←', '→']);
    await page.keyboard.press('Escape');

    // Menupunkterne fortæller skærmlæsere om genvejen.
    await expect(page.getByRole('button', { name: 'Formue', exact: true })).toHaveAttribute('aria-keyshortcuts', '5');
    await expect(page.locator('#sidebar .nav-group[data-section="learn"]')).toHaveAttribute('aria-keyshortcuts', '4');
    await expect(page.locator('#sidebar .nav-item[data-section="budget"]')).toHaveAttribute('aria-keyshortcuts', '8');
});

test('månedsstatus: en kort opsummering efter gem - stigning, placering i året, fald, måneder i træk og "Se måneden"', async ({ page }) => {
    await page.goto('/index.html');
    const toast = page.locator('.toast').last();
    const save = async (date, bank) => {
        await page.getByRole('button', { name: '+ Månedsstatus' }).click();
        const dialog = page.getByRole('dialog', { name: 'Månedsstatus' });
        await dialog.getByLabel('Dato').fill(date);
        await dialog.getByLabel('Bank- og opsparingskonti', { exact: true }).fill(String(bank));
        await dialog.getByRole('button', { name: 'Gem i begge' }).click();
        await expect(dialog).toBeHidden();
    };

    await save('2026-01-31', 100000);
    await expect(toast).toHaveText('Din første månedsstatus er gemt. Gem en igen næste måned, så kan du se, hvordan din formue udvikler sig.Fortryd');
    await expect(toast.getByRole('button', { name: 'Se måneden' })).toHaveCount(0);

    // Kun én måned i år indtil nu: ingen "bedste måned" endnu.
    await save('2026-02-28', 115000);
    await expect(toast).toHaveText(/^Din formue steg 15\.000 kr\. siden 31\. jan\. 2026\.(Se måneden)?Fortryd$/);

    await save('2026-03-31', 140000);
    await expect(toast).toContainText('Din formue steg 25.000 kr. siden 28. feb. 2026 – årets bedste måned indtil videre! Du har gemt din status 3 måneder i træk.');

    await save('2026-04-30', 133000);
    await expect(toast).toContainText('Din formue faldt 7.000 kr. siden 31. mar. 2026. Det sker – det er udviklingen over tid, der tæller. Du har gemt din status 4 måneder i træk.');

    // En manglende måned står i beskeden, og rækken starter forfra. +3.000 er nr. 3 af årets fire.
    await save('2026-06-30', 136000);
    await expect(toast).toContainText('Din formue steg 3.000 kr. siden 30. apr. 2026 (2 mdr.) – din 3. bedste måned i år.');
    await expect(toast).not.toContainText('i træk');

    await toast.getByRole('button', { name: 'Se måneden' }).click();
    expect(await page.evaluate(() => document.body.dataset.section)).toBe('month');
    await expect(page.locator('#monthYear')).toHaveValue('2026');
    await expect(page.locator('#monthPeriod')).toHaveValue('6');
});

test('månedsstatus kan fortrydes fra beskeden: historikken, Formue-felterne og Oversigt er som før', async ({ page }) => {
    await page.goto('/index.html');
    const save = async (date, bank) => {
        await page.getByRole('button', { name: '+ Månedsstatus' }).click();
        const dialog = page.getByRole('dialog', { name: 'Månedsstatus' });
        await dialog.getByLabel('Dato').fill(date);
        await dialog.getByLabel('Bank- og opsparingskonti', { exact: true }).fill(String(bank));
        await dialog.getByRole('button', { name: 'Gem i begge' }).click();
        await expect(dialog).toBeHidden();
    };
    const stored = () => page.evaluate(() => ['netWorthHistory', 'portfolioHistory', 'monthlyStatusLast', 'netWorthData'].map(k => localStorage.getItem(k)));

    await save('2026-08-31', 100000);
    const before = await stored();
    await save('2026-09-30', 120000);
    await expect(page.locator('#ovNetWorth')).toHaveText('120.000 kr.');
    await page.locator('.toast').last().getByRole('button', { name: 'Fortryd' }).click();
    await expect(page.locator('.toast').last()).toHaveText('Månedsstatus for 30. sep. 2026 er fortrudt.');
    expect(await stored()).toEqual(before);
    await expect(page.locator('#ovNetWorth')).toHaveText('100.000 kr.');
    expect(await page.locator('#netCatKontanter').inputValue()).toBe('100000');

    // Er der gemt noget siden, fortrydes intet - så den nye ændring ikke går tabt.
    await save('2026-09-30', 130000);
    const fortryd = page.locator('.toast').last().getByRole('button', { name: 'Fortryd' });
    await page.evaluate(() => {
        const h = JSON.parse(localStorage.getItem('netWorthHistory'));
        h[0].note = 'Rettet bagefter';
        localStorage.setItem('netWorthHistory', JSON.stringify(h));
    });
    await fortryd.click();
    await expect(page.locator('.toast').last()).toHaveText('Statussen kan ikke fortrydes, fordi der er ændret i dine tal siden.');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('netWorthHistory')).length)).toBe(2);
});

test('indstillinger: grupper, foldet sammen, med valget til højre, og kun én åben ad gangen', async ({ page }) => {
    await page.goto('/index.html');
    await page.locator('#settingsBtn').click();
    const dialog = page.getByRole('dialog', { name: 'Indstillinger' });
    const summaries = dialog.locator('summary');
    await expect(summaries).toHaveText([/^Udseende og app(Mørkt|Lyst) tema$/, 'VærktøjerAlle', 'PåmindelserTil', 'Data og backup', 'KodelåsFra']);
    await expect(dialog.getByRole('button', { name: 'Gem mine data' })).toBeHidden();

    await summaries.filter({ hasText: 'Påmindelser' }).click();
    await dialog.getByLabel('Påmind mig om månedsstatus ved hvert månedsskifte').uncheck();
    await expect(summaries.filter({ hasText: 'Påmindelser' })).toHaveText('PåmindelserFra');
    await summaries.filter({ hasText: 'Data og backup' }).click();
    await expect(dialog.getByRole('button', { name: 'Gem mine data' })).toBeVisible();
    await expect(dialog.getByLabel('Påmind mig om månedsstatus ved hvert månedsskifte')).toBeHidden();

    // Med tal og uden backup står det med rødt ved gruppen; "Næste skridt" åbner gruppen direkte.
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
        localStorage.setItem('netWorthHistory', JSON.stringify([{date: '2026-09-30', value: 1000, liquid: 1000, netCatKontanter: 1000, netCatAktier: 0, netCatPension: 0, netCatFrivaerdi: 0, netCatAndet: 0, debt: 0}]));
        localStorage.removeItem('lastBackupAt');
    });
    await page.reload();
    await page.getByRole('button', { name: 'Åbn indstillinger' }).click();
    await expect(dialog.locator('#settingsDataState')).toHaveText('Ingen backup');
    await expect(dialog.locator('#settingsDataState')).toHaveClass(/is-warn/);
    await expect(dialog.getByRole('button', { name: 'Gem mine data' })).toBeVisible();
});

test('noter på månedsstatus: gemmes, vises i tabellen, på grafen og i Månedsoverblik, bliver ved og kan rettes', async ({ page }) => {
    await page.goto('/index.html');
    const save = async (date, bank, note) => {
        await page.locator('.app-header .monthly-status-btn').click();
        const dialog = page.getByRole('dialog', { name: 'Månedsstatus' });
        await dialog.getByLabel('Dato').fill(date);
        await dialog.getByLabel('Bank- og opsparingskonti', { exact: true }).fill(String(bank));
        if(note !== undefined) await dialog.getByLabel('Note (valgfri)').fill(note);
        await dialog.getByRole('button', { name: 'Gem i begge' }).click();
        await expect(dialog).toBeHidden();
    };
    await save('2026-08-31', 100000);
    await save('2026-09-30', 150000, '  Bonus   fra arbejdet ');

    // Gemt (ryddet op) i formuehistorikken, og vist i tabellen og ved punktet på grafen.
    const history = () => page.evaluate(() => JSON.parse(localStorage.getItem('netWorthHistory')));
    expect((await history()).map(h => h.note)).toEqual([undefined, 'Bonus fra arbejdet']);
    await page.evaluate(() => showSection('formue'));
    await expect(page.locator('#netWorthHistoryTableBody tr').nth(1).locator('.note-cell')).toHaveText('Bonus fra arbejdet');
    const point = await page.evaluate(() => {
        const ds = netWorthHistoryChart.data.datasets[0];
        const meta = netWorthHistoryChart.getDatasetMeta(0).data;
        return {notes: ds.data.map(d => d.note), style: meta[1].options.pointStyle, plain: meta[0].options.pointStyle,
            footer: netWorthHistoryChart.options.plugins.tooltip.callbacks.footer([{raw: ds.data[1]}])};
    });
    expect(point).toEqual({notes: ['', 'Bonus fra arbejdet'], style: 'rectRot', plain: 'circle', footer: ['Note: Bonus fra arbejdet']});

    // Månedsoverblik viser noten for måneden.
    await page.evaluate(() => showMonthOverview(2026, 9));
    await expect(page.locator('#monthNotes')).toHaveText('Note: Bonus fra arbejdet');
    await page.evaluate(() => showMonthOverview(2026, 8));
    await expect(page.locator('#monthNotes')).toBeHidden();

    // Gemmes datoen igen uden at røre noten, bliver den (feltet viser den gemte note).
    await page.locator('.app-header .monthly-status-btn').click();
    const dialog = page.getByRole('dialog', { name: 'Månedsstatus' });
    await dialog.getByLabel('Dato').fill('2026-09-30');
    await expect(dialog.getByLabel('Note (valgfri)')).toHaveValue('Bonus fra arbejdet');
    await dialog.getByLabel('Dato').fill('2026-10-31');
    await expect(dialog.getByLabel('Note (valgfri)')).toHaveValue('');
    await page.keyboard.press('Escape');

    // Kun noten ændret: gemmes uden at spørge om at overskrive.
    await save('2026-09-30', 150000, 'Bonus');
    await expect(page.getByRole('dialog', { name: 'Overskriv eksisterende data?' })).toHaveCount(0);
    expect((await history())[1].note).toBe('Bonus');

    // Gem i Formue for samme dato beholder noten; "Ret" kan ændre den. Tekst vises som tekst, ikke HTML.
    await page.evaluate(() => { showSection('formue'); document.getElementById('snapshotDate').value = '2026-09-30'; return saveNetWorthSnapshot(); });
    const confirm = page.getByRole('dialog', { name: 'Overskriv eksisterende data?' });
    if(await confirm.count()) await confirm.getByRole('button', { name: 'Erstat data' }).click();
    await expect.poll(async () => (await history())[1].note).toBe('Bonus');
    await page.getByRole('button', { name: 'Ret datapunktet for 30. sep. 2026' }).click();
    const edit = page.getByRole('dialog', { name: /Ret formue/ });
    await edit.getByLabel('Note (valgfri)').fill('<b>Flyttede</b>');
    await edit.getByRole('button', { name: 'Gem ændringer' }).click();
    await expect(page.locator('#netWorthHistoryTableBody tr').nth(1).locator('.note-cell')).toHaveText('<b>Flyttede</b>');
    await expect(page.locator('#netWorthHistoryTableBody b')).toHaveCount(0);

    // CSV: noten kommer med i filen og læses ind igen.
    const [download] = await Promise.all([page.waitForEvent('download'),
        page.locator('#section-formue').getByRole('button', { name: 'Download som CSV' }).click()]);
    const csv = require('fs').readFileSync(await download.path(), 'utf8');
    expect(csv).toContain('"Note"');
    expect(csv).toContain('"<b>Flyttede</b>"');
    await page.evaluate(() => { localStorage.setItem('netWorthHistory', '[]'); renderNetWorthHistory(); });
    await page.locator('#netWorthCsvUpload').setInputFiles(await download.path());
    await expect.poll(async () => (await history()).map(h => h.note)).toEqual([undefined, '<b>Flyttede</b>']);
});

test('månedsstatus uden en tidligere status på enheden starter med de seneste tal fra historikken, ikke 0', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        // Historik gemt under Formue (eller fra en fil) - men ingen månedsstatus gemt på denne enhed.
        const nw = (date, kontanter, aktier, pension, frivaerdi, andet, debt) => ({date, netCatKontanter: kontanter, netCatAktier: aktier,
            netCatPension: pension, netCatFrivaerdi: frivaerdi, netCatAndet: andet, debt, liquid: kontanter + aktier, value: kontanter + aktier + pension + frivaerdi + andet - debt});
        localStorage.setItem('netWorthHistory', JSON.stringify([nw('2026-09-30', 64000, 290000, 276000, 50000, 15000, 40000), nw('2026-08-31', 60000, 280000, 270000, 50000, 15000, 42000)]));
        localStorage.setItem('portfolioHistory', JSON.stringify([{date: '2026-09-30', stockValue: 286000, cash: 4000, portfolioValue: 290000, traded: 0, deposit: 0, dividend: 0}]));
        localStorage.removeItem('monthlyStatusLast');
    });
    await page.reload();
    await page.locator('.app-header .monthly-status-btn').click();
    const dialog = page.getByRole('dialog', { name: 'Månedsstatus' });
    await expect(dialog.locator('.status-intro')).toContainText('30. sep. 2026');
    const value = label => dialog.getByLabel(label, { exact: true });
    await expect(value('Bank- og opsparingskonti')).toHaveValue('60000');     // 64.000 − 4.000 i depotet
    await expect(value('Kontanter i aktiedepot')).toHaveValue('4000');
    await expect(value('Værdi af aktier')).toHaveValue('286000');
    await expect(value('Pension')).toHaveValue('276000');
    await expect(value('Friværdi i bolig')).toHaveValue('50000');
    await expect(value('Andet')).toHaveValue('15000');
    await expect(value('Gæld')).toHaveValue('40000');
});

test('månedsstatus fanger tastefejl: et nul for meget eller et tomt felt advares under feltet og før der gemmes', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        const nw = {date: '2026-09-30', netCatKontanter: 64000, netCatAktier: 290000, netCatPension: 276000, netCatFrivaerdi: 0, netCatAndet: 15000, debt: 40000, liquid: 354000, value: 605000};
        localStorage.setItem('netWorthHistory', JSON.stringify([nw]));
        localStorage.setItem('portfolioHistory', JSON.stringify([{date: '2026-09-30', stockValue: 286000, cash: 4000, portfolioValue: 290000, traded: 0, deposit: 0, dividend: 0}]));
    });
    await page.reload();
    await page.locator('.app-header .monthly-status-btn').click();
    const dialog = page.getByRole('dialog', { name: 'Månedsstatus' });
    await dialog.getByLabel('Dato').fill('2026-10-31');
    const field = label => dialog.getByLabel(label, { exact: true });
    const diff = label => dialog.locator('.status-field', { has: page.getByLabel(label, { exact: true }) }).locator('.status-diff');

    // Under feltet, mens man skriver.
    await field('Pension').fill('2760000');
    await expect(diff('Pension')).toHaveText('+2.484.000 kr. siden sidst – et nul for meget?');
    await expect(diff('Pension')).toHaveClass(/is-warning/);
    await field('Andet').fill('0');
    await expect(diff('Andet')).toContainText('feltet er 0. Glemt at udfylde?');
    // En almindelig ændring advarer ikke.
    await field('Gæld').fill('38000');
    await expect(diff('Gæld')).toHaveText('−2.000 kr. siden sidst');

    // Før der gemmes: "Er tallene rigtige?" - Ret tallene går tilbage til det første felt.
    await dialog.getByRole('button', { name: 'Gem i begge' }).click();
    const warning = page.getByRole('dialog', { name: 'Er tallene rigtige?' });
    await expect(warning).toContainText('276.000 kr. → 2.760.000 kr.');
    await expect(warning).toContainText('Et nul for meget?');
    await expect(warning).toContainText('15.000 kr. → 0 kr.');
    await warning.getByRole('button', { name: 'Ret tallene' }).click();
    await expect(warning).toBeHidden();
    await expect(field('Pension')).toBeFocused();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('netWorthHistory')).length)).toBe(1);

    // Rettet pension; "Andet" er faktisk 0 nu - Gem alligevel gemmer.
    await field('Pension').fill('280000');
    await dialog.getByRole('button', { name: 'Gem i begge' }).click();
    const one = page.getByRole('dialog', { name: 'Er tallet rigtigt?' });
    await expect(one).toContainText('15.000 kr. → 0 kr.');
    await expect(one).not.toContainText('Pension');
    await one.getByRole('button', { name: 'Gem alligevel' }).click();
    await expect(dialog).toBeHidden();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('netWorthHistory')).at(-1));
    expect(saved).toMatchObject({date: '2026-10-31', netCatPension: 280000, netCatAndet: 0, debt: 38000});
});

test('Dit år i farver: tolv måneder i grøn og rød, manglende og kommende måneder, og et klik åbner måneden', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        const nw = (date, value) => ({date, value, liquid: value, netCatKontanter: value, netCatAktier: 0, netCatPension: 0, netCatFrivaerdi: 0, netCatAndet: 0, debt: 0});
        localStorage.setItem('netWorthHistory', JSON.stringify([nw('2025-12-31', 100000), nw('2026-01-31', 140000), nw('2026-02-28', 130000), nw('2026-04-30', 150000)]));
    });
    await page.reload();
    await page.evaluate(() => showMonthOverview(2026, 4));
    const cells = page.locator('#yearColorsGrid .ycell');
    await expect(cells).toHaveCount(12);
    await expect(page.locator('#yearColorsTitle')).toHaveText('Dit år i farver – 2026');
    await expect(cells.nth(0)).toHaveClass(/is-up l4/);            // +40.000 = årets største
    await expect(cells.nth(1)).toHaveClass(/is-down l1/);          // −10.000
    await expect(cells.nth(2)).toHaveClass(/is-none/);             // ingen status i marts
    await expect(cells.nth(2)).toBeDisabled();
    await expect(cells.nth(3)).toHaveClass(/is-up l2 is-selected/); // +20.000 over 2 måneder, valgt
    await expect(page.locator('#yearColorsDetail')).toHaveText('April: +20.000 kr. (2 mdr.)');

    await cells.nth(1).hover();
    await expect(page.locator('#yearColorsDetail')).toHaveText('Februar: −10.000 kr.');
    await cells.nth(0).click();
    await expect(page.locator('#monthPeriod')).toHaveValue('1');
    await expect(cells.nth(0)).toHaveAttribute('aria-pressed', 'true');
    await expect(cells.nth(0)).toHaveAttribute('aria-label', 'Januar: +40.000 kr.');
});

test('kompakt på telefon: "Tilføj datapunkt" er foldet sammen fra start, åbnes og huskes, og kortene står tæt @mobil', async ({ page }) => {
    await page.goto('/index.html');
    const phone = await page.evaluate(() => window.innerWidth <= 640);
    test.skip(!phone, 'kun på telefoner');
    await page.evaluate(() => showSection('formue'));
    const nwToggle = page.locator('#nwEntryPanel .panel-toggle');
    await expect(nwToggle).toHaveAttribute('aria-expanded', 'false');
    await page.evaluate(() => showSection('portfolio'));
    await expect(page.locator('#ptEntryPanel .panel-toggle')).toHaveAttribute('aria-expanded', 'false');
    // Et foldet panel, man ikke selv har valgt, gemmer intet valg.
    expect(await page.evaluate(() => localStorage.getItem('collapsed:nwEntryPanel'))).toBeNull();

    // Åbner man det, er det åbent næste gang.
    await page.evaluate(() => showSection('formue'));
    await nwToggle.click();
    await expect(nwToggle).toHaveAttribute('aria-expanded', 'true');
    await page.reload();
    await page.evaluate(() => showSection('formue'));
    await expect(page.locator('#nwEntryPanel .panel-toggle')).toHaveAttribute('aria-expanded', 'true');

    // 8 px mellem kortene.
    const gap = await page.evaluate(() => {
        const panels = [...document.querySelectorAll('#section-formue .full-width-below > .panel')].filter(p => p.offsetParent).map(p => p.getBoundingClientRect());
        return Math.round(panels[1].top - panels[0].bottom);
    });
    expect(gap).toBeLessThanOrEqual(8);
});

test('forklaringer bag "?" i kortets hjørne: skjult fra start, åbnes og lukkes, én ad gangen', async ({ page }) => {
    await page.goto('/index.html');
    // Alle markerede forklaringer er flyttet bag et "?"; ingen står frit i et kort.
    expect(await page.evaluate(() => [...document.querySelectorAll('[data-card-help]')].every(n => n.closest('.card-help-pop')))).toBe(true);

    await page.evaluate(() => showSection('formue'));
    const buffer = page.locator('.panel', { has: page.locator('#bufferMonths') });
    const btn = buffer.getByRole('button', { name: 'Forklaring: Nødopsparing' });
    const pop = buffer.locator('.card-help-pop');
    await expect(pop).toBeHidden();
    await expect(buffer.getByText('Hvorfor 3–6 måneder?')).toBeHidden();
    await btn.click();
    await expect(pop).toBeVisible();
    await expect(pop).toContainText('Hvorfor 3–6 måneder?');
    await expect(pop).toContainText('En tommelfingerregel');
    await expect(btn).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(pop).toBeHidden();
    await expect(btn).toBeFocused();

    // Kun én ad gangen: åbnes "Hvor rig er jeg?", lukkes Nødopsparing.
    await btn.click();
    const rich = page.locator('.panel', { hasText: 'Hvor rig er jeg?' });
    await rich.getByRole('button', { name: 'Forklaring: Hvor rig er jeg?' }).click();
    await expect(pop).toBeHidden();
    await expect(rich.locator('.card-help-pop')).toContainText('CEPOS');
    await page.locator('#pageTitle').click();      // klik udenfor lukker
    await expect(rich.locator('.card-help-pop')).toBeHidden();

    // Månedsoverblik og ASK vs. Aktiedepot har også et "?".
    await page.evaluate(() => { showSection('tools'); showTool(1); });
    const strategy = page.locator('#tool1 .panel', { hasText: 'Optimal realiseringsstrategi' });
    await strategy.getByRole('button', { name: 'Forklaring: Optimal realiseringsstrategi' }).click();
    await expect(strategy.locator('.card-help-pop')).toContainText('Forklaring');
    await expect(strategy.locator('.card-help-pop')).toContainText('Eksempel');
});

test('bundmenuen bliver, når man vælger år og periode i Månedsoverblik (kun tastaturfelter skjuler den) @mobil', async ({ page }) => {
    await page.goto('/index.html');
    const phone = await page.evaluate(() => window.innerWidth <= 640);
    test.skip(!phone, 'bundmenuen findes kun på telefoner');
    await page.evaluate(() => {
        localStorage.setItem('netWorthHistory', JSON.stringify([{date: '2026-08-31', value: 100000}, {date: '2026-09-30', value: 110000}]));
    });
    await page.reload();
    await page.evaluate(() => showSection('month'));
    const bar = page.getByRole('navigation', { name: 'Bundmenu' });
    await page.locator('#monthPeriod').focus();
    await page.locator('#monthPeriod').selectOption('8');
    await expect(page.locator('#monthPeriod')).toBeFocused();
    await expect(bar).toBeVisible();
    // Et felt med tastatur skjuler den stadig.
    await page.evaluate(() => showSection('formue'));
    await page.locator('#wealthAge').focus();
    await expect(bar).toBeHidden();
});

test('Formuehistorik: Ryd (skraldespand) og Prognose står små i kortets overskrift, og prognoseteksten under grafen er væk', async ({ page }) => {
    await page.goto('/index.html');
    // Et års historik, så der er en prognose (og dermed en Prognose-knap).
    await page.evaluate(() => localStorage.setItem('netWorthHistory', JSON.stringify(Array.from({length: 13}, (_, i) => {
        const d = new Date(Date.UTC(2025, 9 + i, 0)).toISOString().slice(0, 10);
        return {date: d, value: 500000 + i * 10000, liquid: 300000};
    }))));
    await page.reload();
    await page.evaluate(() => showSection('formue'));
    const head = page.locator('.panel-head', { hasText: 'Formuehistorik' });
    await expect(head.getByRole('button', { name: 'Ryd hele historikken' })).toBeVisible();
    await expect(head.getByRole('button', { name: 'Prognose' })).toBeVisible();
    await expect(page.locator('#nwForecastNote')).toHaveCount(0);
});

test('Tilpas oversigt er et lille symbol i topbjælken ved øjet, og "?", Prognose og Ryd står på linje i Formuehistorik @mobil', async ({ page }) => {
    await page.goto('/index.html');
    // Et års historik, så der er en prognose (og dermed en Prognose-knap).
    await page.evaluate(() => localStorage.setItem('netWorthHistory', JSON.stringify(Array.from({length: 13}, (_, i) => {
        const d = new Date(Date.UTC(2025, 9 + i, 0)).toISOString().slice(0, 10);
        return {date: d, value: 500000 + i * 10000, liquid: 300000};
    }))));
    await page.reload();
    const center = sel => page.locator(sel).evaluate(e => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; });
    const btn = page.getByRole('button', { name: 'Tilpas oversigt' });
    await expect(btn).toBeVisible();
    await expect(btn).toHaveText('');
    // I topbjælken lige før øjet, samme størrelse og på linje.
    expect(await btn.evaluate(b => b.nextElementSibling?.id)).toBe('hideAmountsBtn');
    expect(Math.abs(await center('#customizeCardsBtn') - await center('#hideAmountsBtn'))).toBeLessThanOrEqual(1);
    const [a, eye] = [await btn.boundingBox(), await page.locator('#hideAmountsBtn').boundingBox()];
    expect(Math.round(a.width)).toBe(Math.round(eye.width));
    // Kun på Oversigt.
    await page.evaluate(() => showSection('budget'));
    await expect(btn).toBeHidden();

    await page.evaluate(() => showSection('formue'));
    // Først når skriften er hentet, har overskriften sin endelige bredde.
    await page.evaluate(() => document.fonts.ready);
    const centers = await Promise.all(['.panel-head .eyebrow', '#forecastToggle', '.panel-head .mini-icon-btn', '.panel-head .card-help-btn'].map(center));
    expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(2);
});

test('Næste skridt: hvert skridt kan skjules (med fortryd), og uden skridt er kortet væk', async ({ page }) => {
    // En dato uden kalenderpåmindelser (frister for skat og pension), så kun de faste skridt står der.
    await page.clock.setFixedTime(new Date('2026-10-15T12:00:00'));
    await page.goto('/index.html');
    const panel = page.locator('#ovNextPanel');
    const steps = panel.locator('#ovNext li');
    // Ny bruger: formue og budget mangler.
    await expect(panel).toBeVisible();
    await expect(steps).toHaveCount(2);
    await expect(steps.nth(0)).toContainText('Skriv dine aktiver og din gæld ind.');

    // Skjul "Udfyld formue" - og fortryd.
    await steps.nth(0).getByRole('button', { name: 'Skjul: Skriv dine aktiver og din gæld ind.' }).click();
    await expect(steps).toHaveCount(1);
    await page.locator('.toast').getByRole('button', { name: 'Fortryd' }).click();
    await expect(steps).toHaveCount(2);

    // Skjul begge: kortet forsvinder, og det huskes.
    await steps.nth(0).getByRole('button', { name: /^Skjul:/ }).click();
    await steps.nth(0).getByRole('button', { name: /^Skjul:/ }).click();
    await expect(panel).toBeHidden();
    await page.reload();
    await expect(page.locator('#ovNextPanel')).toBeHidden();

    // Backup-skridtet kommer igen efter 30 dage.
    await page.evaluate(() => {
        localStorage.setItem('netWorthHistory', JSON.stringify([{date: '2026-09-30', value: 100000, liquid: 100000, netCatKontanter: 100000}]));
        localStorage.setItem('budgetItems', JSON.stringify({catBolig: [{label: 'Husleje', amount: 5000}]}));
        localStorage.setItem('netWorthGoals', JSON.stringify([{id: 'g', name: 'Mål', metric: 'value', target: 200000, deadline: null}]));
        localStorage.setItem('monthlyReminderOff', '1');
    });
    await page.reload();
    await expect(steps).toHaveCount(1);
    await expect(steps.nth(0)).toContainText('Tag en backup');
    await steps.nth(0).getByRole('button', { name: /^Skjul:/ }).click();
    await expect(page.locator('#ovNextPanel')).toBeHidden();
    const until = await page.evaluate(() => JSON.parse(localStorage.getItem('nextStepsHidden')).backup - Date.now());
    expect(Math.round(until / 86400000)).toBe(30);
});

/**
 * Gemmer tal, så "Næste skridt" kun har kalenderpåmindelser: formue med aktier og pension,
 * budget, et mål, en ny backup og ingen påmindelse om månedsstatus.
 * @param {{aktier?:number, pension?:number, tax?:Object}} [opts] tax = Skattegrænses tal pr. år
 */
async function seedForCalendar(page, {aktier = 250000, pension = 200000, tax = null} = {}){
    await page.evaluate(([aktier, pension, tax]) => {
        localStorage.setItem('netWorthHistory', JSON.stringify([{date: '2026-11-30', value: 60000 + aktier + pension, liquid: 60000 + aktier,
            netCatKontanter: 60000, netCatAktier: aktier, netCatPension: pension, netCatFrivaerdi: 0, netCatAndet: 0, debt: 0}]));
        localStorage.setItem('budgetItems', JSON.stringify({catBolig: [{label: 'Husleje', amount: 5000}]}));
        localStorage.setItem('netWorthGoals', JSON.stringify([{id: 'g', name: 'Mål', metric: 'value', target: 2000000, deadline: null}]));
        localStorage.setItem('monthlyReminderOff', '1');
        localStorage.setItem('lastBackupAt', String(Date.now()));
        if(tax) localStorage.setItem('taxTracker', JSON.stringify({married: false, years: tax}));
        else localStorage.removeItem('taxTracker');
    }, [aktier, pension, tax]);
    await page.reload();
}

test('Næste skridt i december: aktieindkomsten, pension og forskudsopgørelsen – og × skjuler resten af året', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-05T12:00:00'));
    await page.goto('/index.html');
    const steps = page.locator('#ovNext li');
    // En ny bruger uden tal får kun "kom i gang"-skridtene, ingen frister.
    await expect(page.locator('#ovNext li.is-calendar')).toHaveCount(0);

    await seedForCalendar(page, {tax: {2026: {realizedGains: 56000}}});
    await expect(steps).toHaveCount(3);
    await expect(steps.locator('.ov-next-when')).toHaveText(['Inden nytår', 'Inden 31. december', 'Klar i TastSelv']);
    await expect(steps.nth(0).locator('.ov-next-body')).toHaveText('Du har 23.400 kr. plads til 27 % i 2026. Mange realiserer gevinst op til grænsen, før året slutter.');
    await expect(steps.nth(1).locator('.ov-next-body')).toHaveText('Indbetalinger til privat ratepension tæller i det år, banken bogfører dem – op til 68.700 kr. i 2026. Mange banker har en tidligere frist.');
    await expect(steps.nth(2)).toContainText('Forskudsopgørelsen for 2027 er klar.');
    const link = steps.nth(2).getByRole('link', { name: 'Åbn skat.dk (åbner i en ny fane)' });
    await expect(link).toHaveAttribute('href', 'https://skat.dk/borger/forskudsopgoerelse');
    await expect(link).toHaveAttribute('target', '_blank');

    // Knappen åbner Skattegrænse.
    await steps.nth(0).getByRole('button', { name: 'Åbn Skattegrænse' }).click();
    await expect(page.locator('#tool7')).toBeVisible();
    await page.evaluate(() => showSection('overview'));

    // Uden tal i Skattegrænse: grænsen fra calc.js. Uden aktier og pension: kun forskudsopgørelsen.
    await seedForCalendar(page);
    await expect(steps.nth(0)).toContainText('Aktieindkomst op til 79.400 kr. beskattes med 27 % i 2026. Mange tjekker før nytår, om de vil realisere gevinst.');
    await seedForCalendar(page, {aktier: 0, pension: 0});
    await expect(steps.locator('.ov-next-when')).toHaveText(['Klar i TastSelv']);
    // Ingen plads tilbage til lav sats: intet om at realisere.
    await seedForCalendar(page, {tax: {2026: {realizedGains: 90000}}});
    await expect(steps.locator('.ov-next-when')).toHaveText(['Inden 31. december', 'Klar i TastSelv']);

    // × skjuler pensionspåmindelsen resten af året; næste december kommer den igen.
    await steps.nth(0).getByRole('button', { name: /^Skjul: Indbetalinger til privat ratepension/ }).click();
    await expect(page.locator('.toast')).toContainText('Påmindelsen er skjult resten af året.');
    await expect(steps.locator('.ov-next-when')).toHaveText(['Klar i TastSelv']);
    expect(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('nextStepsHidden'))))).toEqual(['cal:pension:2026']);
    await page.reload();
    await expect(steps.locator('.ov-next-when')).toHaveText(['Klar i TastSelv']);
    await page.clock.setFixedTime(new Date('2027-12-05T12:00:00'));
    await page.reload();
    await expect(page.locator('#ovNext li[data-step="cal:pension:2027"]')).toContainText('Indbetalinger til privat ratepension');
});

test('Næste skridt i januar: årets nye ASK-loft, når calc.js har satserne for det nye år', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2027-01-06T12:00:00'));
    await page.goto('/index.html');
    await seedForCalendar(page);
    const step = page.locator('#ovNext li[data-step="cal:newRules:2027"]');
    await expect(step.locator('.ov-next-when')).toHaveText('Nyt i 2027');
    await expect(step.locator('.ov-next-body')).toHaveText('ASK-loftet er hævet til 179.300 kr. Hvad du kan indskyde i år, regnes ud fra kontoens værdi 31. december.');
    await step.getByRole('button', { name: 'Se satserne' }).click();
    await expect(page.locator('#guideAccounts')).toHaveAttribute('open', '');

    // Kun pension: loftet for ratepension i stedet.
    await page.evaluate(() => showSection('overview'));
    await seedForCalendar(page, {aktier: 0});
    await expect(step.locator('.ov-next-body')).toHaveText('Loftet for fradrag på ratepension er 70.700 kr. i 2027. Det gælder både det, du selv indbetaler, og det, der går via arbejdsgiveren.');

    // Et år, calc.js ikke har satser for (her 2040): ingen påmindelse med sidste års tal.
    await page.clock.setFixedTime(new Date('2040-01-06T12:00:00'));
    await page.reload();
    await expect(page.locator('#ovNext li[data-step="cal:newRules:2040"]')).toHaveCount(0);
});

test('Næste skridt i marts og april: årsopgørelsen er klar, og så fristen 1. maj', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2027-03-26T12:00:00'));
    await page.goto('/index.html');
    await seedForCalendar(page, {tax: {2026: {realizedGains: 56000}}});
    const steps = page.locator('#ovNext li');
    await expect(steps).toHaveCount(1);
    await expect(steps.locator('.ov-next-when')).toHaveText('Frist 1. maj');
    await expect(steps.locator('.ov-next-body')).toHaveText('Årsopgørelsen for 2026 er klar. Mange tjekker aktier, fradrag og pension. I Skattegrænse står din aktieindkomst til 56.000 kr.');
    await expect(steps.getByRole('link', { name: /^Åbn skat\.dk/ })).toHaveAttribute('href', 'https://skat.dk/borger/aarsopgoerelse');

    // De sidste to uger: fristen tæller ned.
    await page.clock.setFixedTime(new Date('2027-04-20T12:00:00'));
    await page.reload();
    await expect(steps).toHaveCount(1);
    await expect(steps.locator('.ov-next-when')).toHaveText('Frist 1. maj');
    await expect(steps).toContainText('Om 11 dage lukker fristen for at rette årsopgørelsen for 2026.');

    // Efter fristen og midt på året: ingen påmindelser.
    for(const day of ['2027-05-02', '2027-08-15']){
        await page.clock.setFixedTime(new Date(day + 'T12:00:00'));
        await page.reload();
        await expect(page.locator('#ovNext li.is-calendar')).toHaveCount(0);
    }
});

test('Næste skridt: kalenderpåmindelserne passer på skærmen, og × står ved mærket @mobil', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-05T12:00:00'));
    await page.goto('/index.html');
    await seedForCalendar(page, {tax: {2026: {realizedGains: 56000}}});
    const items = page.locator('#ovNext li.is-calendar');
    await expect(items).toHaveCount(3);
    for(const item of await items.all()){
        const boxes = await item.evaluate(li => {
            const r = n => n.getBoundingClientRect();
            const when = r(li.querySelector('.ov-next-when')), hide = r(li.querySelector('.ov-next-hide')), panel = r(li.closest('.panel'));
            return {overlap: when.right > hide.left && when.top < hide.bottom && hide.top < when.bottom,
                inside: r(li).right <= panel.right + 0.5 && hide.right <= panel.right + 0.5, overflow: li.scrollWidth > li.clientWidth + 1};
        });
        expect(boxes).toEqual({overlap: false, inside: true, overflow: false});
    }
});

test('Oversigt: kortene åbner deres side, og en søjle vælges med ét tryk og åbner måneden med det næste @mobil', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        const nw = (date, value) => ({date, value, liquid: value, netCatKontanter: value, netCatAktier: 0, netCatPension: 0, netCatFrivaerdi: 0, netCatAndet: 0, debt: 0});
        localStorage.setItem('netWorthHistory', JSON.stringify([nw('2026-06-30', 100000), nw('2026-07-31', 110000), nw('2026-08-31', 120000), nw('2026-09-30', 125000)]));
        localStorage.setItem('overviewCards', JSON.stringify(['netWorth', 'growth', 'fire', 'buffer']));
    });
    await page.reload();
    const section = () => page.evaluate(() => document.body.dataset.section);

    // Kortene: hele kortet er en knap til tallets side.
    for(const [card, target] of [['netWorth', 'formue'], ['growth', 'month'], ['buffer', 'formue']]){
        await page.evaluate(() => showSection('overview'));
        await page.locator(`#ovKpis [data-card="${card}"]`).click();
        expect(await section(), card).toBe(target);
    }
    await page.evaluate(() => showSection('overview'));
    await expect(page.locator('#ovKpis [data-card="netWorth"]')).toHaveAccessibleName(/åbn Formue$/);
    await page.locator('#ovKpis [data-card="fire"]').click();
    await expect(page.locator('#pageTitle')).toHaveText('FIRE-beregner (4%-reglen)');

    // Grafen: første tryk vælger søjlen og viser "Se måneden", andet tryk på samme søjle åbner måneden.
    await page.evaluate(() => showSection('overview'));
    const barPoint = index => page.evaluate(i => {
        const bar = overviewChart.getDatasetMeta(0).data[i];
        const r = overviewChart.canvas.getBoundingClientRect();
        return {x: r.left + bar.x, y: r.top + (bar.y + bar.base) / 2};
    }, index);
    // Uden animation, så søjlerne står, hvor de ender.
    const still = () => page.evaluate(() => { overviewChart.options.animation = false; overviewChart.update('none'); overviewChart.canvas.scrollIntoView({block: 'center'}); });
    await still();
    let p = await barPoint(2);
    await page.mouse.click(p.x, p.y);
    const pick = page.locator('#ovChartPick');
    await expect(pick).toBeVisible();
    await expect(pick).toContainText('31. aug. 2026: 120.000 kr.');
    await expect(pick.getByRole('button', { name: 'Se august 2026 →' })).toBeVisible();
    expect(await section()).toBe('overview');                     // ét tryk åbner ikke noget

    // Et tryk på en anden søjle flytter valget; et tryk uden for grafen fjerner det.
    p = await barPoint(1);
    await page.mouse.click(p.x, p.y);
    await expect(pick).toContainText('31. jul. 2026');
    await page.locator('#pageTitle').click();
    await expect(pick).toBeHidden();

    // Andet tryk på samme søjle åbner måneden. Klikket på titlen rullede siden op, så grafen
    // rulles frem igen først (nettoformuen øverst på kortet gør det højere end før).
    await still();
    p = await barPoint(2);
    await page.mouse.click(p.x, p.y);
    await expect(pick).toContainText('31. aug. 2026');
    await page.mouse.click(p.x, p.y);
    await expect.poll(section).toBe('month');
    await expect(page.locator('#monthPeriod')).toHaveValue('8');

    // Linket gør det samme.
    await page.evaluate(() => showSection('overview'));
    await still();
    p = await barPoint(3);
    await page.mouse.click(p.x, p.y);
    await pick.getByRole('button', { name: 'Se september 2026 →' }).click();
    await expect(page.locator('#monthPeriod')).toHaveValue('9');
});

test('Månedsoverblik: stryg til siden og ←/→ skifter måned, også på tværs af år og hen over en manglende måned @mobil', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        const nw = (date, value) => ({date, value, liquid: value, netCatKontanter: value});
        localStorage.setItem('netWorthHistory', JSON.stringify([nw('2025-11-30', 90000), nw('2025-12-31', 100000), nw('2026-01-31', 105000), nw('2026-03-31', 115000)]));
    });
    await page.reload();
    await page.evaluate(() => showMonthOverview(2025, 12));
    const period = () => page.evaluate(() => `${document.getElementById('monthYear').value}-${document.getElementById('monthPeriod').value}`);
    expect(await period()).toBe('2025-12');

    {
        /** Et stryg over indholdet: dx > 0 er mod højre (forrige måned). Touch-hændelser med
         *  kun de felter, koden læser (Safari tillader ikke new Touch() på en side). */
        const swipe = (dx, dy = 0) => page.evaluate(([dx, dy]) => {
            const area = document.querySelector('#monthContent .stats');
            const r = area.getBoundingClientRect();
            const x0 = r.left + r.width / 2, y0 = r.top + 20;
            const fire = (type, touches, changed) => {
                const e = new Event(type, {bubbles: true});
                Object.defineProperty(e, 'touches', {value: touches});
                Object.defineProperty(e, 'changedTouches', {value: changed});
                area.dispatchEvent(e);
            };
            fire('touchstart', [{clientX: x0, clientY: y0}], [{clientX: x0, clientY: y0}]);
            fire('touchend', [], [{clientX: x0 + dx, clientY: y0 + dy}]);
        }, [dx, dy]);
        await swipe(-120);
        expect(await period()).toBe('2026-1');                       // næste måned, nyt år
        await swipe(-120);
        expect(await period()).toBe('2026-3');                       // februar mangler
        await swipe(-120);
        expect(await period()).toBe('2026-3');                       // ikke længere
        await swipe(120);
        expect(await period()).toBe('2026-1');
        await swipe(-30, 200);                                       // et lodret træk (rul) skifter ikke
        expect(await period()).toBe('2026-1');
    }

    // ←/→ på tastaturet gør det samme (computer).
    await page.evaluate(() => showMonthOverview(2026, 1));
    await page.keyboard.press('ArrowLeft');
    expect(await period()).toBe('2025-12');
    await page.keyboard.press('ArrowRight');
    expect(await period()).toBe('2026-1');
    // Hele året: et år ad gangen.
    await page.evaluate(() => setMonthPeriod(0));
    await page.keyboard.press('ArrowLeft');
    expect(await period()).toBe('2025-0');
});

test('guidet månedsstatus på telefon: ét felt ad gangen, Uændret med ét tryk, note, opsummering og gem @mobil', async ({ page }) => {
    await page.goto('/index.html');
    const phone = await page.evaluate(() => window.innerWidth <= 640);
    test.skip(!phone, 'den guidede status er til telefoner');
    await page.evaluate(() => {
        localStorage.setItem('netWorthHistory', JSON.stringify([{date: '2026-09-30', netCatKontanter: 64000, netCatAktier: 290000, netCatPension: 276000, netCatFrivaerdi: 0, netCatAndet: 15000, debt: 40000, liquid: 354000, value: 605000}]));
        localStorage.setItem('portfolioHistory', JSON.stringify([{date: '2026-09-30', stockValue: 286000, cash: 4000, portfolioValue: 290000, traded: 0, deposit: 0, dividend: 0}]));
        localStorage.setItem('monthlyStatusLast', JSON.stringify({bank: 60000, physical: 0, depotCash: 4000, stocks: 286000, pension: 276000, homeEquity: 0, other: 15000, debt: 40000}));
    });
    await page.reload();
    await page.getByRole('navigation', { name: 'Bundmenu' }).getByRole('button', { name: /Status/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Månedsstatus' });
    const progress = dialog.locator('.guided-progress');
    // Fysiske kontanter og friværdi var 0 sidst og springes over: 12 trin i stedet for 14.
    await expect(progress).toHaveText('1 af 12');
    await dialog.getByLabel('Hvilken dato gælder tallene?').fill('2026-10-31');
    await dialog.getByRole('button', { name: 'Næste' }).click();

    // Bank: et nyt tal med en tastefejl-advarsel, så rettet.
    await expect(dialog.locator('.guided-label')).toHaveText('Bank- og opsparingskonti');
    const field = dialog.locator('#guidedInput');
    await expect(field).toHaveValue('60000');
    await field.fill('600000');
    await expect(dialog.locator('.guided-diff')).toContainText('et nul for meget?');
    await field.fill('62000');
    await expect(dialog.locator('.guided-diff')).toHaveText('+2.000 kr. siden sidst');
    await dialog.getByRole('button', { name: 'Næste' }).click();

    // Resten: Uændret / Ingen med ét tryk - Pension får et nyt tal.
    while(!(await dialog.locator('.guided-label').textContent()).startsWith('Pension')){
        await dialog.locator('.guided-actions .btn-secondary').click();
    }
    await field.fill('280000');
    await dialog.getByRole('button', { name: 'Næste' }).click();
    for(let i = 0; i < 2; i++) await dialog.getByRole('button', { name: 'Uændret' }).click();   // Andet og Gæld (Friværdi springes over)
    await expect(dialog.locator('.guided-label')).toHaveText('Note til måneden (valgfri)');
    await field.fill('Bonus');
    await dialog.getByRole('button', { name: 'Næste' }).click();

    // Opsummering og gem.
    await expect(progress).toHaveText('12 af 12');
    await expect(dialog).toContainText('2 tal er ændret siden sidst.');
    await expect(dialog).toContainText('Note: Bonus');
    await expect(dialog.locator('.guided-skipped')).toHaveText('Sprunget over, fordi de var 0 sidst: fysiske kontanter og friværdi i bolig. Udfyld dem');
    // "Udfyld dem" går til det første af dem, og nu er alle 14 trin med.
    await dialog.getByRole('button', { name: 'Udfyld dem' }).click();
    await expect(dialog.locator('.guided-label')).toHaveText('Fysiske kontanter');
    await expect(progress).toHaveText('3 af 14');
    await field.fill('500');
    await dialog.getByRole('button', { name: 'Næste' }).click();
    while(!(await dialog.locator('.guided-label').textContent()).startsWith('Note')){
        await dialog.getByRole('button', { name: 'Næste' }).click();
    }
    await dialog.getByRole('button', { name: 'Næste' }).click();
    await expect(progress).toHaveText('14 af 14');
    await expect(dialog.locator('.guided-skipped')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Gem i begge' }).click();
    await expect(dialog).toBeHidden();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('netWorthHistory')).at(-1));
    expect(saved).toMatchObject({date: '2026-10-31', netCatKontanter: 66500, netCatPension: 280000, netCatAndet: 15000, debt: 40000, note: 'Bonus'});
    await expect(page.locator('.toast').last()).toContainText('Din formue steg');

    // "Hele skemaet" skifter til det almindelige skema med det, man har skrevet.
    await page.getByRole('navigation', { name: 'Bundmenu' }).getByRole('button', { name: /Status/ }).click();
    await dialog.getByRole('button', { name: 'Næste' }).click();
    await field.fill('70000');
    await dialog.getByRole('button', { name: 'Hele skemaet' }).click();
    await expect(page.getByRole('dialog', { name: 'Månedsstatus' }).getByLabel('Bank- og opsparingskonti', { exact: true })).toHaveValue('70000');
});

test('Formue: små kurver over 12 måneder i nøgletallene, farvet efter udviklingen, uden at skubbe overskriften @mobil', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        const nw = (date, value, debt) => ({date, value, liquid: value * 0.6, netCatKontanter: value * 0.3, netCatAktier: value * 0.3, netCatPension: value * 0.4 + debt, netCatFrivaerdi: 0, netCatAndet: 0, debt});
        localStorage.setItem('netWorthHistory', JSON.stringify([nw('2025-06-30', 300000, 10000), nw('2025-12-31', 400000, 30000), nw('2026-06-30', 450000, 40000), nw('2026-09-30', 500000, 50000)]));
    });
    await page.reload();
    await page.evaluate(() => showSection('formue'));
    const spark = id => page.locator(`#${id}`).locator('xpath=ancestor::div[contains(@class,"stat")][1]').locator('.stat-spark svg');
    await expect(spark('netWorthTotal')).toHaveClass(/is-up/);
    await expect(spark('netAssetsTotal')).toHaveClass(/is-up/);
    await expect(spark('netDebtTotal')).toHaveClass(/is-down/);      // gælden steg: rød
    // Kun de seneste 12 måneder (juni 2025 er med som start: præcis 12 måneder før).
    expect(await spark('netWorthTotal').locator('polyline').getAttribute('points').then(p => p.trim().split(' ').length)).toBe(3);
    // Overskrifterne står på én linje og rammes ikke af kurven.
    const rows = await page.evaluate(() => [...document.querySelectorAll('.compact-stats .stat')].filter(s => s.offsetParent).map(st => {
        const label = st.querySelector('.label').getBoundingClientRect();
        const end = (st.querySelector('.help-tip') || st.querySelector('.label')).getBoundingClientRect().right;
        return {oneLine: label.height < 26, clear: st.querySelector('.stat-spark').getBoundingClientRect().left >= end - 1};
    }));
    expect(rows.every(r => r.oneLine && r.clear)).toBe(true);
});

test('Oversigt: små kurver i kortene på større skærme, aldrig oven i teksten, og ikke på telefoner @mobil', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        const nw = [], pt = [];
        for(let i = 0; i < 14; i++){
            const date = new Date(Date.UTC(2025, 8 + i, 0)).toISOString().slice(0, 10);
            nw.push({date, value: 500000 + i * 20000, liquid: 300000 + i * 9000, netCatKontanter: 60000, netCatAktier: 240000, netCatPension: 200000 + i * 4000, netCatFrivaerdi: 0, netCatAndet: 0, debt: 50000 - i * 1000});
            pt.push({date, portfolioValue: 240000 + i * 8000, stockValue: 240000 + i * 8000, cash: 0, traded: 4000, deposit: 4000, dividend: i % 3 ? 0 : 500});
        }
        // Et meget stort tal, så nettoformuen fylder.
        nw.at(-1).value = 123456789012;
        localStorage.setItem('netWorthHistory', JSON.stringify(nw));
        localStorage.setItem('portfolioHistory', JSON.stringify(pt));
        localStorage.setItem('budgetItems', JSON.stringify({catBolig: [{label: 'Husleje', amount: 9000}]}));
    });
    await page.reload();
    const phone = await page.evaluate(() => window.innerWidth <= 640);
    const ids = await page.evaluate(() => Object.keys(OVERVIEW_CARDS));
    let shown = 0;
    for(let i = 0; i < ids.length; i += 4){
        const four = ids.slice(i, i + 4);
        while(four.length < 4) four.push(ids.find(id => !four.includes(id)));
        const cards = await page.evaluate(four => {
            localStorage.setItem('overviewCards', JSON.stringify(four));
            renderOverview();
            const range = document.createRange();
            return [...document.querySelectorAll('#ovKpis .stat')].map(stat => {
                const spark = stat.querySelector('.ov-spark');
                const visible = !!spark.querySelector('svg') && getComputedStyle(spark).display !== 'none' && getComputedStyle(spark).visibility !== 'hidden';
                const s = spark.getBoundingClientRect();
                const overlaps = visible && [...stat.children].filter(c => c !== spark && !c.classList.contains('visually-hidden')).some(c => {
                    range.selectNodeContents(c);
                    return [...range.getClientRects()].some(r => r.width && r.left < s.right && r.right > s.left && r.top < s.bottom && r.bottom > s.top);
                });
                return {id: stat.dataset.card, visible, overlaps, hasGraph: !!spark.querySelector('svg')};
            });
        }, four);
        for(const c of cards){
            expect(c.overlaps, c.id).toBe(false);
            if(c.id === 'budget') expect(c.hasGraph).toBe(false);      // ingen historik
            if(phone) expect(c.visible, c.id).toBe(false);
            if(c.visible) shown++;
        }
    }
    if(!phone) expect(shown).toBeGreaterThan(8);                       // de fleste kort har plads
});

test('historiktabellerne: korte datoer på telefoner, der bliver stående, når tabellen rulles til siden @mobil', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        const nw = (date, value) => ({date, value, liquid: value, netCatKontanter: value, netCatAktier: 0, netCatPension: 0, netCatFrivaerdi: 0, netCatAndet: 0, debt: 0});
        localStorage.setItem('netWorthHistory', JSON.stringify([nw('2026-08-31', 100000), nw('2026-09-15', 110000), nw('2026-09-30', 120000)]));
        localStorage.setItem('portfolioHistory', JSON.stringify([{date: '2026-09-30', portfolioValue: 5000, stockValue: 5000, cash: 0, deposit: 5000, traded: 5000, dividend: 0}]));
    });
    await page.reload();
    const phone = await page.evaluate(() => window.innerWidth <= 640);
    const dates = sel => page.locator(`${sel} tr td:first-child`).evaluateAll(cells => cells.map(c => c.innerText.trim()));

    await page.evaluate(() => showSection('formue'));
    // To datoer i september: de korte får dagen med, så de kan skelnes.
    expect(await dates('#netWorthHistoryTableBody')).toEqual(phone
        ? ['aug. 26', '15. sep. 26', '30. sep. 26'] : ['31. aug. 2026', '15. sep. 2026', '30. sep. 2026']);
    // CSV'en har stadig den fulde dato.
    expect(await page.locator('#netWorthHistoryTableBody td[data-csv]').first().getAttribute('data-csv')).toBe('2026-08-31');
    await page.evaluate(() => showSection('portfolio'));
    expect(await dates('#ptTableBody')).toEqual([phone ? 'sep. 26' : '30. sep. 2026']);

    if(phone){
        await page.evaluate(() => showSection('formue'));
        const wrap = page.locator('#netWorthHistoryTableBody').locator('xpath=ancestor::div[contains(@class,"data-table-wrap")]');
        await wrap.scrollIntoViewIfNeeded();
        const left = () => page.locator('#netWorthHistoryTableBody td').first().evaluate(c => c.getBoundingClientRect().left);
        const before = await left();
        await wrap.evaluate(w => { w.scrollLeft = 300; });
        expect(Math.abs(await left() - before)).toBeLessThanOrEqual(1);
    }
});

test('Nyt i Økonomis: én besked efter en opdatering, listen med "Ny", og altid i menuen', async ({ page }) => {
    // En ny bruger uden tal får ingen besked.
    await page.goto('/index.html');
    await expect(page.locator('.toast')).toHaveCount(0);
    const latest = await page.evaluate(() => WHATS_NEW[0].date);
    expect(await page.evaluate(() => localStorage.getItem('newsSeen'))).toBe(latest);

    // En bruger med tal, der sidst så en ældre nyhed, får én besked - og kun én gang.
    await page.evaluate(() => {
        localStorage.setItem('netWorthHistory', JSON.stringify([{date: '2026-09-30', value: 1000, liquid: 1000, netCatKontanter: 1000, netCatAktier: 0, netCatPension: 0, netCatFrivaerdi: 0, netCatAndet: 0, debt: 0}]));
        localStorage.setItem('newsSeen', WHATS_NEW[2].date);
    });
    await page.reload();
    const count = await page.evaluate(() => WHATS_NEW[0].items.length + WHATS_NEW[1].items.length);
    const toast = page.locator('.toast', { hasText: 'Økonomis er opdateret' });
    await expect(toast).toHaveText(`Økonomis er opdateret med ${count} nyheder.Se nyt`);
    await toast.getByRole('button', { name: 'Se nyt' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nyt i Økonomis' });
    await expect(dialog.locator('.whats-new-tag')).toHaveCount(2);
    await expect(dialog.locator('.whats-new-entry').first()).toContainText('Ny');
    await dialog.getByRole('button', { name: 'Luk' }).click();
    await page.reload();
    await expect(page.locator('.toast', { hasText: 'Økonomis er opdateret' })).toHaveCount(0);

    // Listen kan altid åbnes fra menuen (uden "Ny").
    await page.locator('#whatsNewBtn').click();
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.whats-new-tag')).toHaveCount(0);
    expect(await dialog.locator('.whats-new-entry').count()).toBe(await page.evaluate(() => WHATS_NEW.length));
});

test('Nyt i Økonomis: nyhederne står med den nyeste først og har hver sin dato', async ({ page }) => {
    await page.goto('/index.html');
    const dates = await page.evaluate(() => WHATS_NEW.map(e => e.date));
    expect(dates).toEqual([...dates].sort().reverse());
    expect(new Set(dates).size).toBe(dates.length);
});

test('Dit år i tal på Oversigt i januar: årets tal, hele året i Månedsoverblik, og × skjuler det til næste år', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2027-01-10T12:00:00'));
    await page.goto('/index.html');
    await expect(page.locator('#ovYearReview')).toBeHidden();      // ingen tal endnu
    await page.evaluate(() => {
        const nw = (date, value) => ({date, value, liquid: value, netCatKontanter: value, netCatAktier: 0, netCatPension: 0, netCatFrivaerdi: 0, netCatAndet: 0, debt: 0});
        localStorage.setItem('netWorthHistory', JSON.stringify([nw('2025-12-31', 100000), nw('2026-03-31', 130000), nw('2026-06-30', 125000), nw('2026-12-31', 150000)]));
    });
    await page.reload();
    const card = page.locator('#ovYearReview');
    await expect(card.getByRole('heading', { name: 'Dit 2026 i tal' })).toBeVisible();
    await expect(card.locator('.year-lead')).toHaveText('Din nettoformue steg 50.000 kr. (+50,0 %) i 2026.');
    await expect(card.locator('.year-fact')).toHaveText(['Bedste månedjan.–mar.', 'Måneder med fremgang2 af 3']);
    // Kortet står øverst - også over grafen og nøgletallene.
    const top = sel => page.locator(sel).evaluate(n => n.getBoundingClientRect().top);
    expect(await top('#ovYearReview')).toBeLessThan(Math.min(await top('#ovKpis'), await top('.ov-chart-panel')));

    await card.getByRole('button', { name: 'Se hele 2026' }).click();
    expect(await page.evaluate(() => document.body.dataset.section)).toBe('month');
    await expect(page.locator('#monthYear')).toHaveValue('2026');
    await expect(page.locator('#monthPeriod')).toHaveValue('0');

    await page.evaluate(() => showSection('overview'));
    await card.getByRole('button', { name: 'Skjul Dit 2026 i tal' }).click();
    await expect(card).toBeHidden();
    await page.reload();
    await expect(card).toBeHidden();

    // Uden for januar står kortet der ikke.
    await page.evaluate(() => localStorage.removeItem('yearReviewHidden'));
    await page.clock.setFixedTime(new Date('2027-02-01T12:00:00'));
    await page.reload();
    await expect(card).toBeHidden();
});

test('Mine mål på Oversigt: hvornår du når målet i dit tempo, før eller efter fristen', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-10-15T12:00:00'));
    await page.goto('/index.html');
    await page.evaluate(() => {
        localStorage.setItem('netWorthGoals', JSON.stringify([
            {id: 'a', name: 'Første million', metric: 'value', target: 1000000, deadline: null},
            {id: 'b', name: 'Snart', metric: 'value', target: 600000, deadline: '2035-12-31'},
            {id: 'c', name: 'Travlt', metric: 'value', target: 900000, deadline: '2027-01-31'}
        ]));
        const nw = (date, value) => ({date, value, liquid: value, netCatKontanter: value, netCatAktier: 0, netCatPension: 0, netCatFrivaerdi: 0, netCatAndet: 0, debt: 0});
        localStorage.setItem('netWorthHistory', JSON.stringify([nw('2025-09-30', 400000), nw('2026-09-30', 520000)]));
    });
    await page.reload();
    const pace = page.locator('#ovGoals .ov-goal-pace');
    // Ca. 10.000 kr. om måneden: 480.000, 80.000 og 380.000 kr. mangler -> 48, 8 og 38 måneder fra oktober 2026.
    await expect(pace).toHaveText(['I dit tempo: okt. 2030', 'I dit tempo: jun. 2027 – før fristen', 'I dit tempo: dec. 2029 – efter fristen']);
    await expect(pace.nth(1)).toHaveClass(/is-up/);
    await expect(pace.nth(2)).toHaveClass(/is-down/);

    // Én status giver intet tempo; et nået mål siger det.
    await page.evaluate(() => {
        localStorage.setItem('netWorthHistory', JSON.stringify([{date: '2026-09-30', value: 650000, liquid: 650000, netCatKontanter: 650000, netCatAktier: 0, netCatPension: 0, netCatFrivaerdi: 0, netCatAndet: 0, debt: 0}]));
    });
    await page.reload();
    await expect(pace).toHaveText(['Dit tempo vises efter to månedsstatusser', 'Målet er nået', 'Dit tempo vises efter to månedsstatusser']);
});

test('vælg dine værktøjer: skjulte værktøjer forsvinder fra menuen, Oversigt og genvejene, og kommer igen', async ({ page }) => {
    await page.goto('/index.html');
    const dialog = page.getByRole('dialog', { name: 'Indstillinger' });
    await openSettings(page, 'Værktøjer');
    await expect(dialog.locator('#settingsToolsState')).toHaveText('Alle');
    await dialog.getByLabel('ASK vs. Aktiedepot').uncheck();
    for(const name of ['Hvor meget kan jeg låne?', 'Køb eller leje?', 'Gældsafvikling']) await dialog.getByLabel(name).uncheck();
    await expect(dialog.locator('#settingsToolsState')).toHaveText('7 af 11');
    await page.keyboard.press('Escape');

    // Menuen: Bolig & lån er væk, og Investering står på det første synlige værktøj.
    await expect(page.locator('#sidebar .nav-group[data-section="housing"]')).toBeHidden();
    await expect(page.locator('#tabBtn1')).toBeHidden();
    await expect(page.locator('#tabBtn2')).toHaveClass(/active/);
    // Oversigt: kun de synlige værktøjer (og Porteføljetrackeren).
    await expect(page.locator('.ov-tool:visible strong')).toHaveText(['Aktiedepot: fast + månedligt', 'FIRE-beregner', 'Pension', 'Porteføljetracker', 'Skattegrænse', 'Tips & viden', 'Fundamental analyse', 'Teknisk analyse']);
    // Genvejen til en skjult side gør intet.
    await page.keyboard.press('3');
    expect(await page.evaluate(() => document.body.dataset.section)).toBe('overview');

    // Valget huskes, og værktøjerne kan vises igen.
    await page.reload();
    await expect(page.locator('#sidebar .nav-group[data-section="housing"]')).toBeHidden();
    await openSettings(page, 'Værktøjer');
    await dialog.getByLabel('Gældsafvikling').check();
    await expect(page.locator('#sidebar .nav-group[data-section="housing"]')).toBeAttached();
    expect(await page.locator('#sidebar .nav-group[data-section="housing"]').evaluate(n => n.hidden)).toBe(false);
    await expect(page.locator('#housingTabBtn3')).toHaveClass(/active/);
});

test('vælg dine værktøjer: arket Værktøjer i bundmenuen viser kun de valgte @mobil', async ({ page }) => {
    await page.goto('/index.html');
    const phone = await page.evaluate(() => window.innerWidth <= 640);
    test.skip(!phone, 'bundmenuen findes kun på telefoner');
    // 'tabBtn6' er det gamle id for Tips & viden (fra før den flyttede til Lær) og skjuler den stadig.
    await page.evaluate(() => localStorage.setItem('hiddenTools', JSON.stringify(['tabBtn1', 'tabBtn2', 'tabBtn3', 'tabBtn5', 'tabBtn7', 'tabBtn6', 'learnTabBtn2', 'learnTabBtn3', 'budget'])));
    await page.reload();
    await page.getByRole('navigation', { name: 'Bundmenu' }).getByRole('button', { name: 'Værktøjer' }).click();
    const sheet = page.locator('#navSheet');
    await expect(sheet.locator('.nav-sheet-label')).toHaveText(['Bolig & lån']);
    await expect(sheet.locator('.nav-sheet-item')).toHaveText(['Hvor meget kan jeg låne?', 'Køb eller leje?', 'Gældsafvikling']);
    // 'budget' fra dengang Budget var et værktøj glemmes: Budget står under Trackers.
    await page.keyboard.press('Escape');
    await page.getByRole('navigation', { name: 'Bundmenu' }).getByRole('button', { name: 'Trackers' }).click();
    await expect(sheet.locator('.nav-sheet-item')).toHaveText(['Formuetracker', 'Porteføljetracker', 'Månedsoverblik', 'Budget']);
});

test('vælg dine værktøjer: Budget er en tracker og kan ikke skjules - et gammelt valg om at skjule det glemmes', async ({ page }) => {
    await page.goto('/index.html');
    // Gemt, dengang Budget lå under Værktøjer: Budget og ASK vs. Aktiedepot er skjult.
    await page.evaluate(() => localStorage.setItem('hiddenTools', JSON.stringify(['budget', 'tabBtn1'])));
    await page.reload();
    await expect(page.locator('#tabBtn1')).toBeHidden();
    expect(await page.locator('#sidebar .nav-item[data-section="budget"]').evaluate(n => n.hidden)).toBe(false);
    await page.keyboard.press('8');
    expect(await page.evaluate(() => document.body.dataset.section)).toBe('budget');

    const dialog = page.getByRole('dialog', { name: 'Indstillinger' });
    await openSettings(page, 'Værktøjer');
    await expect(dialog.locator('#settingsToolsState')).toHaveText('10 af 11');
    await expect(dialog.locator('#toolSettings legend')).toHaveText(['Investering', 'Bolig & lån', 'Lær']);
    await expect(dialog.locator('#toolSettings').getByLabel('Budget')).toHaveCount(0);
    // Næste valg gemmes uden 'budget'.
    await dialog.getByLabel('ASK vs. Aktiedepot').check();
    await expect(dialog.locator('#settingsToolsState')).toHaveText('Alle');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('hiddenTools')))).toEqual([]);
});

test('Slet alle data: en tydelig bekræftelse, og bagefter er alt væk undtagen temaet', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        localStorage.setItem('netWorthHistory', JSON.stringify([{date: '2026-09-30', value: 1000, liquid: 1000, netCatKontanter: 1000, netCatAktier: 0, netCatPension: 0, netCatFrivaerdi: 0, netCatAndet: 0, debt: 0}]));
        localStorage.setItem('theme', 'light');
    });
    await page.reload();
    await openSettings(page, 'Data og backup');
    await page.getByRole('button', { name: 'Slet alle data' }).click();
    const confirm = page.getByRole('dialog', { name: 'Slet alle data?' });
    await expect(confirm).toContainText('Det kan ikke fortrydes.');
    // Annullér med krydset: intet slettes.
    await confirm.getByRole('button', { name: 'Luk' }).click();
    expect(await page.evaluate(() => localStorage.getItem('netWorthHistory'))).not.toBeNull();

    await page.getByRole('button', { name: 'Slet alle data' }).click();
    await page.getByRole('dialog', { name: 'Slet alle data?' }).getByRole('button', { name: 'Slet alt' }).click();
    await page.waitForLoadState('load');
    await expect(page.locator('.toast').last()).toHaveText('Alle dine data er slettet.');
    expect(await page.evaluate(() => localStorage.getItem('netWorthHistory'))).toBeNull();
    expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('light');
    await expect(page.locator('#ovNetWorth')).toHaveText('–');
});

test('Opsparing og afkast i Månedsoverblik: stigningen delt i afkast og resten, også når markedet faldt', async ({ page }) => {
    await page.goto('/index.html');
    await page.evaluate(() => {
        const nw = (date, value) => ({date, value, liquid: value, netCatKontanter: value, netCatAktier: 0, netCatPension: 0, netCatFrivaerdi: 0, netCatAndet: 0, debt: 0});
        const pt = (date, portfolioValue, deposit) => ({date, portfolioValue, stockValue: portfolioValue, cash: 0, deposit, traded: deposit, dividend: 0});
        localStorage.setItem('netWorthHistory', JSON.stringify([nw('2025-12-31', 400000), nw('2026-06-30', 470000), nw('2026-12-31', 450000)]));
        localStorage.setItem('portfolioHistory', JSON.stringify([pt('2025-12-31', 200000, 0), pt('2026-06-30', 260000, 20000), pt('2026-12-31', 250000, 20000)]));
    });
    await page.reload();
    await page.evaluate(() => showMonthOverview(2026, null));
    const panel = page.locator('#monthSplitPanel');
    // Året: +50.000 i alt; porteføljen +50.000 i værdi minus 40.000 indskud = 10.000 afkast, resten 40.000.
    await expect(panel.locator('.savings-split-row')).toHaveText(['Opsparing m.m.+40.000 kr.80 %', 'Afkast+10.000 kr.20 %']);
    await expect(panel.locator('.savings-split-bar')).toHaveAttribute('aria-label', 'Opsparing m.m.: 80 %, Afkast: 20 %');

    // December: formuen faldt 20.000, porteføljen −10.000 i værdi med 20.000 indskudt = −30.000 afkast.
    await page.locator('#monthPeriod').selectOption('12');
    await expect(panel.locator('.savings-split-row')).toHaveText(['Opsparing m.m.+10.000 kr.', 'Afkast−30.000 kr.']);
    await expect(panel.locator('.savings-split-bar')).toHaveCount(0);
    await expect(panel.locator('.savings-split-row dd span').nth(1)).toHaveClass(/is-down/);

    // Uden porteføljepunkter på de samme datoer er kortet væk.
    await page.evaluate(() => { localStorage.setItem('portfolioHistory', '[]'); renderMonthOverview(); });
    await expect(panel).toBeHidden();
});

test('Dit år i tal i januar fortæller, hvor meget af stigningen der var afkast', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2027-01-10T12:00:00'));
    await page.goto('/index.html');
    await page.evaluate(() => {
        const nw = (date, value) => ({date, value, liquid: value, netCatKontanter: value, netCatAktier: 0, netCatPension: 0, netCatFrivaerdi: 0, netCatAndet: 0, debt: 0});
        const pt = (date, portfolioValue, deposit) => ({date, portfolioValue, stockValue: portfolioValue, cash: 0, deposit, traded: deposit, dividend: 0});
        localStorage.setItem('netWorthHistory', JSON.stringify([nw('2025-12-31', 400000), nw('2026-12-31', 500000)]));
        localStorage.setItem('portfolioHistory', JSON.stringify([pt('2025-12-31', 200000, 0), pt('2026-12-31', 280000, 30000)]));
    });
    await page.reload();
    await expect(page.locator('#ovYearReview .year-lead')).toHaveText('Din nettoformue steg 100.000 kr. (+25,0 %) i 2026 – 50.000 kr. af det var afkast.');
});
