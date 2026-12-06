/**
 * @file Installér som app: registrerer service workeren (sw.js), så siden kan
 * lægges på hjemmeskærmen og virker uden internet, og viser en knap i
 * indstillingerne. Chrome, Edge og Android tilbyder selv installationen;
 * på iPhone og iPad forklares det via Del-menuen. Her ligger også vejledningen
 * "Behold dine tal" (Safari kan slette data efter 7 dage uden brug) og
 * forespørgslen om varig lagerplads (navigator.storage.persist()).
 */

if('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')){
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

let deferredInstallPrompt = null;

/**
 * App-ikonets tre farver. En web-app kan ikke selv skifte sit ikon, når den først ligger
 * på hjemmeskærmen: iPhone og Android tager ikonet med, i det øjeblik appen lægges på.
 * Derfor vælger man farven her, før man installerer, og siden peger så på det valgte
 * ikon (apple-touch-icon) og det manifest, der hører til (Chrome og Android).
 */
const APP_ICONS = {
    ametyst: {touch: 'icons/apple-touch-icon.png', manifest: 'manifest.webmanifest'},
    // "Midnat" i indstillingerne; mappen og manifestet hedder stadig black.
    black: {touch: 'icons/black/apple-touch-icon.png', manifest: 'manifest-black.webmanifest'},
    white: {touch: 'icons/white/apple-touch-icon.png', manifest: 'manifest-white.webmanifest'}
};

/** @returns {'ametyst'|'black'|'white'} den valgte farve (ametyst, hvis intet er valgt). */
function readAppIcon(){
    try{
        const id = localStorage.getItem('appIcon');
        // 'green' var standardikonet før december 2026; det er nu ametyst.
        return APP_ICONS[id] ? id : 'ametyst';
    } catch(e){ return 'ametyst'; }
}

/**
 * Peger siden på ikonet og manifestet for en farve og markerer valget i indstillingerne.
 * @param {'ametyst'|'black'|'white'} id
 */
function applyAppIcon(id){
    const icon = APP_ICONS[id] || APP_ICONS.ametyst;
    document.querySelector('link[rel="apple-touch-icon"]').setAttribute('href', icon.touch);
    document.querySelector('link[rel="manifest"]').setAttribute('href', icon.manifest);
    document.querySelectorAll('input[name="appIcon"]').forEach(r => { r.checked = r.value === id; });
}

/**
 * Valget i indstillingerne: huskes, og bruges næste gang appen lægges på hjemmeskærmen.
 * @param {'ametyst'|'black'|'white'} id
 */
function setAppIcon(id){
    try{ localStorage.setItem('appIcon', id); } catch(e){}
    applyAppIcon(id);
}

// isInstalledApp, isIOS og isSafariTab ligger i shared.js: backup-påmindelsen (navigation.js) bruger dem, før denne fil er indlæst.

/**
 * App-afsnittet i indstillingerne står der altid, så man kan se og vælge app-ikonet.
 * Installér-knappen vises kun, hvor browseren kan installere appen, og ikke i den
 * installerede app. Dér forklares i stedet, hvordan man skifter ikon: det kan ikke
 * ske inde fra appen, kun ved at lægge den på hjemmeskærmen igen.
 */
function updateInstallButton(){
    const installed = isInstalledApp();
    document.getElementById('installAppBtn').hidden = installed || !(deferredInstallPrompt || isIOS());
    document.getElementById('appIconHint').textContent = installed
        ? 'Du bruger den installerede app, og dens ikon kan ikke skifte herfra. Tag først en backup under Data og backup, for fjerner du appen, kan dens data forsvinde. Åbn siden i Safari (eller din browser), vælg farven dér, fjern appen fra hjemmeskærmen, læg den på igen, og hent backuppen ind.'
        : 'Ikonet følger med, når du lægger appen på hjemmeskærmen. Vil du skifte senere, så tag først en backup under Data og backup: fjerner du appen, kan dens data forsvinde. Læg den så på igen, og hent backuppen ind.';
}

window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();          // vi viser vores egen knap i stedet for browserens banner
    deferredInstallPrompt = e;
    updateInstallButton();
});

window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    updateInstallButton();
    notify('Appen er installeret. Du finder den på din hjemmeskærm eller i dine programmer.');
});

/** Installerer appen: browserens egen dialog, eller en vejledning på iPhone og iPad. */
async function installApp(){
    if(deferredInstallPrompt){
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        updateInstallButton();
        return;
    }
    openKeepDataDialog({fromSettings: true});
}

// ---- Behold dine tal: Safari kan slette dem, appen på hjemmeskærmen er undtaget ----

/**
 * Hvorfor Safari kan slette tallene, og hvordan de kommer over i appen på hjemmeskærmen.
 * Safari sletter selv al data fra en side, når man har brugt Safari i 7 dage uden at være inde
 * på den (Intelligent Tracking Prevention); apps på hjemmeskærmen er undtaget. Appen har sin egen
 * lagerplads, adskilt fra Safari, så tallene skal med i en fil. Åbnes fra Næste skridt på
 * Oversigt (overview.js) og fra Installér som app i indstillingerne på iPhone og iPad.
 * @param {{fromSettings?:boolean}} [opts] fra indstillingerne: overskriften handler om at
 *   installere, og tippet om ikonfarver kommer med
 */
function openKeepDataDialog({fromSettings = false} = {}){
    // Vises kun på iPhone og iPad; en iPad kan kalde sig Mac (se isIOSDevice i calc.js).
    const device = /iphone|ipod/i.test(navigator.userAgent) ? 'iPhone' : 'iPad';
    const b = text => el('b', {textContent: text});
    // På telefonen ligger indstillingerne under Mere i bundmenuen (bottom-nav.js).
    const settingsPath = matchMedia('(max-width:900px)').matches ? [b('Mere'), ' › ', b('Indstillinger')] : [b('Indstillinger')];
    const hasData = hasUserData();
    const steps = [
        hasData ? ['Gem dine tal i en fil', [
            el('span', {textContent: 'Appen på hjemmeskærmen har sin egen lagerplads, så tallene skal med over.'}),
            el('button', {className: 'btn btn-secondary btn-sm', type: 'button', textContent: 'Gem mine data', onclick: () => exportAllData()})
        ]] : null,
        ['Læg appen på hjemmeskærmen', [el('span', {}, [
            'Tryk på ', b('Del'), ' (firkanten med pilen) i Safari – ser du den ikke, så tryk først på ', b('•••'), '. Vælg ',
            b('Føj til hjemmeskærm'), ', og tryk ', b('Tilføj'), '.'])]],
        hasData ? ['Hent tallene ind i appen', [el('span', {}, [
            'Åbn Økonomis fra hjemmeskærmen, og gå til ', ...settingsPath, ' › ', b('Data og backup'), ' › ', b('Hent data fra fil'), ', og vælg filen.'])]] : null
    ].filter(Boolean);
    openDialog({
        title: fromSettings ? 'Læg appen på hjemmeskærmen' : `Behold dine tal på ${device}`,
        content: el('div', {}, [
            el('p', {className: 'dialog-text', textContent: 'Safari rydder selv op: har du brugt Safari i 7 dage uden at være inde på en side, sletter Safari sidens data. Det gælder også dine tal her. Apps på hjemmeskærmen er undtaget.'}),
            el('ol', {className: 'keep-steps'}, steps.map(([title, body], i) => el('li', {}, [
                el('span', {className: 'keep-num', textContent: String(i + 1), attrs: {'aria-hidden': 'true'}}),
                el('div', {className: 'keep-step'}, [el('strong', {textContent: title}), ...body])
            ]))),
            hasData ? el('p', {className: 'dialog-hint', textContent: 'Bagefter kan du bruge appen i stedet for Safari. Dine tal i Safari bliver liggende, til Safari selv rydder dem.'}) : '',
            fromSettings ? el('p', {className: 'dialog-hint', textContent: 'Er ikonerne på din hjemmeskærm mørke, tonede eller klare (hold fingeren på hjemmeskærmen › Rediger › Tilpas), farver iOS selv app-ikonet. Vælg Standard eller Lys dér for at se det i farver.'}) : ''
        ]),
        actions: [{label: 'Færdig', variant: 'primary'}]
    });
}

const STORAGE_PERSIST_KEY = 'storagePersist';
let persistChecked = false;   // højst én forespørgsel pr. sideindlæsning

/**
 * Beder browseren passe ekstra godt på sidens data (navigator.storage.persist()), første gang
 * der er data at miste. Det beskytter mod oprydning, når enheden mangler plads. Safari siger
 * typisk kun ja i appen på hjemmeskærmen, og ifølge WebKit hjælper det ikke mod Safaris egen
 * sletning efter 7 dage uden brug - det gør kun appen på hjemmeskærmen. Svaret huskes
 * (STORAGE_PERSIST_KEY), og der spørges kun igen, hvis svaret var nej i en browserfane, og
 * siden nu kører som installeret app (shouldRequestPersist i calc.js).
 * Kaldes fra sync.js, hver gang brugeren gemmer noget.
 */
async function requestPersistentStorage(){
    if(persistChecked || !navigator.storage?.persist) return;
    let saved = null;
    try{ saved = JSON.parse(localStorage.getItem(STORAGE_PERSIST_KEY) || 'null'); } catch(e){}
    const installed = isInstalledApp();
    if(!shouldRequestPersist(saved, installed)){ persistChecked = true; return; }
    if(!hasUserData()) return;
    persistChecked = true;
    let granted;
    try{
        granted = (navigator.storage.persisted && await navigator.storage.persisted()) || await navigator.storage.persist();
    } catch(e){ return; }
    try{ localStorage.setItem(STORAGE_PERSIST_KEY, JSON.stringify({granted: granted === true, installed, at: Date.now()})); } catch(e){}
}

applyAppIcon(readAppIcon());
updateInstallButton();
