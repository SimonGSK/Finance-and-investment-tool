/**
 * @file Navigation mellem sektioner (Oversigt, Værktøjer, Trackers) og værktøjer,
 * indstillingspanelet, intro-banneret og fuld backup af alle data som JSON.
 */

/**
 * Gentegner de synlige grafer i en container. Chart.js kan ikke måle en graf,
 * der var skjult, da den blev tegnet, så det skal ske, når den bliver vist.
 * @param {HTMLElement} container
 */
function resizeChartsIn(container){
    container.querySelectorAll('canvas').forEach(canvas => {
        if(canvas.offsetParent !== null) Chart.getChart(canvas)?.resize();
    });
}

/**
 * Viser ét værktøj i en gruppe af faner og skjuler de andre.
 * @param {string} toolPrefix fx 'tool' for #tool1, #tool2 ...
 * @param {string} buttonPrefix fx 'tabBtn' for #tabBtn1 ...
 * @param {number} n
 */
function showToolIn(toolPrefix, buttonPrefix, n){
    // Alle #tool1, #tool2 ... der findes (numrene behøver ikke være i træk: porteføljen, der var
    // nr. 4, har nu sin egen side under Trackers).
    const pattern = new RegExp(`^${toolPrefix}(\\d+)$`);
    document.querySelectorAll(`[id^="${toolPrefix}"]`).forEach(node => {
        const m = pattern.exec(node.id);
        if(!m) return;
        const i = Number(m[1]);
        node.style.display = i === n ? 'block' : 'none';
        document.getElementById(buttonPrefix + i)?.classList.toggle('active', i === n);
    });
    resizeChartsIn(document.getElementById(toolPrefix + n));
}

/**
 * Viser et af investeringsværktøjerne. "Dobbelt fradrag" gælder kun de to
 * første og flyttes derfor ind i det værktøj, der vises. Er Investering ikke
 * den viste sektion, skiftes der dertil.
 * @param {number} n 1 ASK vs. depot, 2 månedligt depot, 3 FIRE, 5 pension, 7 skattegrænse;
 *   4 (porteføljen) har sin egen side under Trackers, og 6 (Tips & viden) ligger under Lær - de åbner dér
 * @param {boolean} [stay] true = skift ikke sektion (bruges ved indlæsning)
 */
function showTool(n, stay){
    if(n === 4){
        if(!stay) showSection('portfolio');
        return;
    }
    if(n === 6){
        showLearnTool(1, stay);
        return;
    }
    showToolIn('tool', 'tabBtn', n);
    const ddRow = document.getElementById('doubleDeductionRow');
    if(n === 1){
        const payTax = document.getElementById('payTaxExternally');
        (payTax.closest('.toggle-wrap') || payTax.closest('.toggle-row')).insertAdjacentElement('afterend', ddRow);
    } else if(n === 2){
        document.getElementById('tool2InflationRow').insertAdjacentElement('afterend', ddRow);
    }
    ddRow.style.display = (n === 1 || n === 2) ? '' : 'none';
    if(n === 3 && typeof updateFireImportButton === 'function') updateFireImportButton();
    if(!stay && document.getElementById('section-tools').style.display === 'none') showSection('tools');
    updatePageHeader();
    closeNav();
}

/**
 * Viser et af værktøjerne under "Bolig & lån".
 * @param {number} n 1 låneevne, 2 køb eller leje, 3 gældsafvikling
 * @param {boolean} [stay] true = skift ikke sektion
 */
function showHousingTool(n, stay){
    showToolIn('housing', 'housingTabBtn', n);
    if(!stay && document.getElementById('section-housing').style.display === 'none') showSection('housing');
    updatePageHeader();
    closeNav();
}

/**
 * Viser en af siderne under "Lær". Siderne er lange, så en ny side starter i toppen.
 * @param {number} n 1 Tips & viden, 2 fundamental analyse, 3 teknisk analyse
 * @param {boolean} [stay] true = skift ikke sektion
 */
function showLearnTool(n, stay){
    const changed = document.getElementById('learn' + n)?.style.display === 'none';
    showToolIn('learn', 'learnTabBtn', n);
    if(!stay && document.getElementById('section-learn').style.display === 'none') showSection('learn');
    else if(!stay && changed) window.scrollTo({top: 0});
    updatePageHeader();
    closeNav();
}

/**
 * Åbner et afsnit på en af Lær-siderne (fx fra et link på en anden side): viser siden,
 * folder afsnittet ud og ruller hen til det.
 * @param {number} n siden, som i showLearnTool
 * @param {string} id afsnittets id, fx 'guideMetrics', eller id på noget inde i et afsnit, fx 'costTry'
 */
function showLearnSection(n, id){
    showLearnTool(n);
    const section = document.getElementById(id);
    if(!section) return;
    // Også et sted inde i et afsnit (fx en Regn selv-boks): afsnittet omkring det foldes ud.
    const details = section.closest('details');
    if(details) details.open = true;
    section.scrollIntoView({block: 'start'});
}

/**
 * Skifter hovedsektion og gentegner dens synlige grafer.
 * @param {'overview'|'tools'|'housing'|'budget'|'learn'|'formue'|'month'|'portfolio'} name
 */
function showSection(name){
    document.body.dataset.section = name;      // fx viser Oversigtens knapper i sidehovedet
    // Den viste sektion får ingen fast display-værdi, så stilarket bestemmer layoutet
    // (fx lægger Oversigten sig i én kolonne med grafen øverst på telefon og tablet).
    document.querySelectorAll('[id^="section-"]').forEach(section => {
        section.style.display = section.id === 'section-' + name ? '' : 'none';
    });
    document.querySelectorAll('.top-tab-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.section === name));
    // Den gruppe, man står i, er foldet ud, og de andre foldes sammen, så menuen ikke bliver lang.
    document.querySelectorAll('.nav-group').forEach(g => g.setAttribute('aria-expanded', String(g.dataset.section === name)));
    if(typeof syncBottomNav === 'function') syncBottomNav(name);    // bundmenuen på telefoner (bottom-nav.js)
    resizeChartsIn(document.getElementById('section-' + name));
    if(name === 'overview' && typeof renderOverview === 'function') renderOverview();
    if(name === 'month' && typeof renderMonthOverview === 'function'){ renderMonthOverview(); showMonthSwipeTip(); }
    updatePageHeader();
    closeNav();
    window.scrollTo({top: 0});
}

// Overskriften øverst på siden: område som lille tekst, værktøj eller side som titel.
const PAGE_TITLES = {
    overview: ['Oversigt', 'Din økonomi'],
    budget: ['Budget', 'Dit budget'],
    month: ['Månedsoverblik', 'Måned for måned'],
    portfolio: ['Portefølje', 'Porteføljetracker'],
    formue: ['Formue', 'Din formue']
};

/**
 * Området og værktøjet, man står i, som de hedder i menuen.
 * @returns {{section:string, area:string, tool:string|null}}
 */
function activePageNames(){
    const btn = document.querySelector('.top-tab-btn.active');
    const section = btn?.dataset.section || 'overview';
    // Kun knappens egen tekst - ikke tallet (antal værktøjer) ved siden af.
    const area = btn ? [...btn.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim() : '';
    const tool = document.querySelector(`.nav-item[data-section="${section}"] + .nav-sub .tab-btn.active`)?.textContent.trim() || null;
    return {section, area, tool};
}

/** Skriver område og titel i sidehovedet ud fra den sektion og det værktøj, der vises. */
function updatePageHeader(){
    const {section, area, tool} = activePageNames();
    let [eyebrow, title] = PAGE_TITLES[section] || [area, area];
    if(tool){ eyebrow = area; title = tool; }
    document.getElementById('pageEyebrow').textContent = eyebrow;
    document.getElementById('pageTitle').textContent = title;
    // Undertitlen bruges kun af Oversigten (seneste månedsstatus), som selv skriver den.
    if(section !== 'overview') document.getElementById('pageSub').textContent = '';
}

/**
 * Folder en menugruppe (Investering, Bolig & lån, Lær) ud eller sammen. Siden skifter
 * ikke - det sker først, når man vælger et værktøj i gruppen.
 * @param {HTMLButtonElement} btn
 */
function toggleNavGroup(btn){
    const open = btn.getAttribute('aria-expanded') !== 'true';
    // Kun én gruppe åben ad gangen, så menuen ikke bliver lang.
    if(open) document.querySelectorAll('.nav-group').forEach(g => { if(g !== btn) g.setAttribute('aria-expanded', 'false'); });
    btn.setAttribute('aria-expanded', String(open));
}

// ---- Menuen på telefoner: glider ind fra venstre ----

/** Åbner menuen på telefon og tablet og flytter fokus til det aktive punkt. */
function openNav(){
    document.body.classList.add('nav-open');
    document.getElementById('menuBtn').setAttribute('aria-expanded', 'true');
    document.querySelector('#sidebar .nav-item.active')?.focus();
}

/** Lukker menuen på telefon og tablet (gør intet, hvis den allerede er lukket). */
function closeNav(){
    if(!document.body.classList.contains('nav-open')) return;
    document.body.classList.remove('nav-open');
    document.getElementById('menuBtn').setAttribute('aria-expanded', 'false');
}

document.addEventListener('keydown', e => { if(e.key === 'Escape' && document.body.classList.contains('nav-open')) closeNav(); });

// Startsiden er Oversigt; værktøjerne står klar i baggrunden.
document.body.dataset.section = 'overview';
showTool(1, true);
showHousingTool(1, true);
showLearnTool(1, true);

// BACKUP_KEYS, exportAllData og importAllData ligger i sync.js.

/** @returns {boolean} om der er data, der ville gå tabt uden backup */
function hasUserData(){
    const read = key => { try{ return JSON.parse(localStorage.getItem(key) || 'null'); } catch(e){ return null; } };
    const items = read('budgetItems') || {};
    return (read('netWorthHistory') || []).length > 0
        || (read('portfolioHistory') || []).length > 0
        || Object.values(items).some(list => list.length > 0)
        || (read('budgetCustomCategories') || []).length > 0
        || read('debtPayoffData') !== null
        || read('monthlyStatusLast') !== null
        || (read('netWorthGoals') || []).length > 0;
}

/**
 * Læser et tidsstempel (millisekunder) fra localStorage.
 * @param {string} key
 * @returns {number|null} null, hvis det mangler eller ikke er et tal
 */
function readTimestamp(key){
    const v = parseInt(localStorage.getItem(key), 10);
    return isNaN(v) ? null : v;
}

/** Skriver "Seneste backup: …" i indstillingspanelet. */
function renderBackupStatus(){
    const last = readTimestamp('lastBackupAt');
    const node = document.getElementById('backupStatus');
    if(!last){
        node.textContent = hasUserData() ? 'Seneste backup: aldrig' : '';
        node.classList.toggle('is-stale', hasUserData());
    } else {
        const days = Math.floor((Date.now() - last) / DAY_MS);
        const ago = days === 0 ? 'i dag' : days === 1 ? 'i går' : `${days} dage siden`;
        node.textContent = `Seneste backup: ${formatDanishDate(todayIso(new Date(last)))} (${ago})`;
        node.classList.toggle('is-stale', days >= backupRemindDays(isSafariTab()));
    }
    renderSettingsSummaries();
}

/** Viser backup-påmindelsen, hvis den er aktuel. */
function checkBackupReminder(){
    const now = Date.now();
    const hasData = hasUserData();
    // I Safari på iPhone og iPad kan dataene slettes efter 7 dage uden brug, så der mindes oftere.
    const safari = isSafariTab();
    if(hasData && !readTimestamp('firstDataAt')) localStorage.setItem('firstDataAt', String(now));
    const {due, daysSinceBackup} = backupReminderDue({
        hasData, now,
        lastBackupAt: readTimestamp('lastBackupAt'),
        firstDataAt: readTimestamp('firstDataAt'),
        snoozedUntil: readTimestamp('backupSnoozedUntil'),
        remindAfterDays: backupRemindDays(safari)
    });
    document.getElementById('backupBanner').hidden = !due;
    if(due){
        document.getElementById('backupBannerText').textContent = daysSinceBackup === null
            ? (safari
                ? 'Du har ikke taget en backup af dine data endnu. I Safari kan dine tal blive slettet efter 7 dage uden brug – download en backup, eller læg appen på hjemmeskærmen.'
                : 'Du har ikke taget en backup af dine data endnu. De findes kun i denne browser – download en backup, så du ikke mister dem.')
            : (safari
                ? `Det er ${daysSinceBackup} dage siden, du sidst tog en backup. I Safari kan dine tal blive slettet efter 7 dage uden brug, så tag en ny – eller læg appen på hjemmeskærmen.`
                : `Det er ${daysSinceBackup} dage siden, du sidst tog en backup. Download en ny, så dine seneste tal også er sikret.`);
    }
}

// ---- Påmindelse om månedsstatus ----

let monthlyReminderState = null;

/** Viser påmindelsen om at gemme månedens tal, hvis den er aktuel (se monthlyStatusReminder i calc.js). */
function checkMonthlyReminder(){
    const banner = document.getElementById('monthlyReminderBanner');
    const latest = typeof latestStatusDate === 'function' ? latestStatusDate() : null;
    monthlyReminderState = monthlyStatusReminder({
        today: todayIso(),
        latestSaved: latest,
        snoozedOn: localStorage.getItem('monthlyReminderSnoozedOn'),
        enabled: localStorage.getItem('monthlyReminderOff') !== '1'
    });
    banner.hidden = !monthlyReminderState.due;
    if(monthlyReminderState.due){
        const monthName = new Date(monthlyReminderState.month + '-15').toLocaleDateString('da-DK', {month:'long'});
        document.getElementById('monthlyReminderText').textContent =
            `Tid til månedsstatus: gem dine tal for ${monthName}, så din formue- og porteføljehistorik bliver ved med at være komplet.`;
    }
}

/**
 * "Tilføj påmindelse til din kalender": henter en .ics-fil med en gentagen begivenhed den
 * sidste dag i hver måned. Telefonen og computeren tilbyder at lægge den i kalenderen.
 */
function downloadMonthlyReminder(){
    const url = location.href.split('#')[0].split('?')[0].replace(/index\.html$/, '');
    const ics = monthlyReminderIcs({today: todayIso(), now: new Date(), url});
    downloadBlob(new Blob([ics], {type: 'text/calendar;charset=utf-8'}), 'okonomis-maanedsstatus.ics');
    notify('Åbn filen, så lægges påmindelsen i din kalender.');
}

/** "Udfyld nu" i påmindelsen: åbner månedsstatus med den foreslåede dato (månedens sidste dag, eller i dag, hvis den ikke er nået). */
function openMonthlyStatusFromReminder(){
    openMonthlyStatus(monthlyReminderState?.suggestedDate);
}

/** "Ikke nu": skjuler påmindelsen resten af dagen; den kommer igen i morgen, til tallene er gemt. */
function snoozeMonthlyReminder(){
    localStorage.setItem('monthlyReminderSnoozedOn', todayIso());
    document.getElementById('monthlyReminderBanner').hidden = true;
    if(monthlyReminderState) monthlyReminderState = {...monthlyReminderState, due: false, snoozed: true};
    notify('Du bliver mindet om det igen i morgen. Du kan slå påmindelsen fra i indstillingerne.');
}

/** Udsætter påmindelsen en uge. */
function snoozeBackupReminder(){
    localStorage.setItem('backupSnoozedUntil', String(Date.now() + 7 * DAY_MS));
    document.getElementById('backupBanner').hidden = true;
    notify('Vi minder dig om det igen om en uge.');
}

/**
 * Skjuler velkomst-banneret og husker det, så det ikke vises igen.
 */
function dismissIntroBanner(){
    document.getElementById('introBanner').style.display = 'none';
    localStorage.setItem('hasSeenIntroBanner', 'true');
}

checkBackupReminder();

if(!localStorage.getItem('hasSeenIntroBanner')){
    document.getElementById('introBanner').style.display = 'flex';
}

/**
 * Åbner eller lukker indstillingspanelet under tandhjulet. Esc eller et klik
 * uden for panelet lukker det også.
 * @param {boolean} [open] tving åben/lukket; udeladt skifter
 * @param {'look'|'tools'|'reminders'|'data'|'lock'} [group] åbn panelet med denne gruppe foldet ud
 */
function toggleSettings(open, group){
    const dialog = document.getElementById('settingsPanel');
    const show = open ?? !dialog.open;
    if(show && !dialog.open){
        closeNav();
        renderBackupStatus();
        renderSettingsSummaries();
        dialog.querySelectorAll('.settings-group').forEach(g => { g.open = g.dataset.group === group; });
        dialog.showModal();
    } else if(!show && dialog.open){
        dialog.close();
    }
}

/**
 * Det, der står til højre for hver gruppe i indstillingerne, så man kan se, hvordan det er
 * sat, uden at folde gruppen ud: tema, værktøjer, påmindelse, seneste backup og kodelås.
 */
function renderSettingsSummaries(){
    const set = (id, text, warn = false) => {
        const node = document.getElementById(id);
        node.textContent = text;
        node.classList.toggle('is-warn', warn);
    };
    set('settingsLookState', document.getElementById('lightTheme').checked ? 'Lyst tema' : 'Mørkt tema');
    set('settingsReminderState', document.getElementById('monthlyReminderToggle').checked ? 'Til' : 'Fra');
    if(typeof toolSettingsState === 'function') set('settingsToolsState', toolSettingsState());
    const last = readTimestamp('lastBackupAt');
    const days = last ? Math.floor((Date.now() - last) / DAY_MS) : null;
    set('settingsDataState', days === null ? (hasUserData() ? 'Ingen backup' : '')
        : days === 0 ? 'Backup i dag' : days === 1 ? 'Backup i går' : `Backup for ${days} dage siden`,
        hasUserData() && (days === null || days >= backupRemindDays(isSafariTab())));
    set('settingsLockState', typeof readAppLock === 'function' && readAppLock() ? 'Til' : 'Fra');
}

// Esc lukker af sig selv (dialogens "cancel"); et klik på den slørede baggrund lukker også.
(function initSettingsDialog(){
    const dialog = document.getElementById('settingsPanel');
    dialog.addEventListener('click', e => { if(e.target === dialog) dialog.close(); });
    // Når noget skiftes i panelet (tema, påmindelse, Face ID ...), følger teksten ved gruppen med.
    dialog.addEventListener('change', () => renderSettingsSummaries());
    dialog.addEventListener('close', () => document.getElementById('settingsBtn').focus());
})();

document.getElementById('doubleDeduction').addEventListener('change', () => {
    setDoubleDeduction(document.getElementById('doubleDeduction').checked);
    update();
    update2();
});
// Påmindelsen om månedsstatus: tjek ved indlæsning, og slå til/fra i indstillingerne.
(function initMonthlyReminder(){
    const toggle = document.getElementById('monthlyReminderToggle');
    toggle.checked = localStorage.getItem('monthlyReminderOff') !== '1';
    toggle.addEventListener('change', () => {
        if(toggle.checked) localStorage.removeItem('monthlyReminderOff');
        else localStorage.setItem('monthlyReminderOff', '1');
        checkMonthlyReminder();
    });
    // Efter alle scripts: påmindelsen læser historikken fra net-worth.js, som indlæses senere.
    document.addEventListener('DOMContentLoaded', checkMonthlyReminder);
})();
