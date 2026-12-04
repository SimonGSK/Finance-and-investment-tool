/**
 * @file Installér som app: registrerer service workeren (sw.js), så siden kan
 * lægges på hjemmeskærmen og virker uden internet, og viser en knap i
 * indstillingerne. Chrome, Edge og Android tilbyder selv installationen;
 * på iPhone og iPad forklares det via Del-menuen.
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

/** @returns {boolean} true, når siden kører som installeret app (fra hjemmeskærmen). */
function isInstalledApp(){
    return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}

/** @returns {boolean} true på iPhone og iPad, hvor appen installeres via Del > Føj til hjemmeskærm. */
function isIOS(){
    return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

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
    openDialog({
        title: 'Læg appen på hjemmeskærmen',
        content: el('div', {}, [
            el('ol', {className:'install-steps'}, [
                el('li', {}, ['Tryk på ', el('strong', {textContent:'Del'}), ' (firkanten med pilen) nederst i Safari.']),
                el('li', {}, ['Vælg ', el('strong', {textContent:'Føj til hjemmeskærm'}), '.']),
                el('li', {}, ['Tryk ', el('strong', {textContent:'Tilføj'}), '.'])
            ]),
            el('p', {className:'dialog-hint', textContent:'På iPhone og iPad har appen sin egen lagerplads, adskilt fra Safari. Vil du have dine tal med, så tryk Gem mine data her i Safari først, og Hent data fra fil i appen bagefter.'}),
            el('p', {className:'dialog-hint', textContent:'Er ikonerne på din hjemmeskærm mørke, tonede eller klare (hold fingeren på hjemmeskærmen › Rediger › Tilpas), farver iOS selv app-ikonet. Vælg Standard eller Lys dér for at se det i farver.'})
        ])
    });
}

applyAppIcon(readAppIcon());
updateInstallButton();
