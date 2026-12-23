/**
 * @file "Nyt i Økonomis": en kort liste over, hvad der er nyt, med den nyeste først. Efter en
 * opdatering viser siden én gang en besked med "Se nyt" (unseenNews i calc.js); listen kan
 * altid åbnes igen fra menuen under Hjælp. Datoen på den nyeste nyhed, man har set, gemmes i
 * localStorage ('newsSeen').
 *
 * Ny funktion? Skriv en linje øverst i WHATS_NEW (en ny dato, eller under dagens), i hverdagssprog.
 */

const WHATS_NEW = [
    {date: '2026-12-23', items: [
        'Budget husker nu, hvad budgettet var i hver måned: ændrer du det i det nye år, står de gamle måneder, som de var. Og under "Måned for måned" ser du, hvad du har brugt pr. måned mod budgettet – i alt eller for én kategori. Tryk på en måned for at se den.'
    ]},
    {date: '2026-12-21', items: [
        'Start altid med beløbene skjult: slå det til under Indstillinger › Udseende og app, så viser du ikke dine tal ved et uheld, når du viser appen frem. Tryk på øjet for at se dem.'
    ]},
    {date: '2026-12-08', items: [
        'Faste udgifter står nu i deres egne kategorier i Budgets "Denne måned", sammen med det, du skriver ind. Tryk ✕ for at fjerne en – kun i denne måned eller fra nu af – og tryk på en kategori for at se, hvad den koster i snit pr. måned. Og så er der kommet en ny kategori: Studie & skole.',
        'I Budget står det nu lige under "Samlet beløb", hvor mange penge der er tilbage – så du kan se det, mens du skriver.'
    ]},
    {date: '2026-12-07', items: [
        'Regn selv på ÅOP under Lær › Tips & viden: se, hvad forskellen på to fondes årlige omkostninger betyder for din opsparing over mange år – med en graf, hvor de to fonde glider fra hinanden.',
        'Din backup tager nu også din opstilling af Oversigt og dine skjulte værktøjer med, så en ny telefon ser ud som den gamle, når du henter filen ind.'
    ]},
    {date: '2026-12-06', items: [
        'Budget ligger nu under Trackers sammen med Formue, Portefølje og Månedsoverblik – det er jo dér, du skriver dine udgifter ind. På en computer følger tastaturgenvejene menuen, så 8 åbner Budget.'
    ]},
    {date: '2026-12-05', items: [
        'Næste skridt på Oversigt minder dig om årets frister for skat og pension – fx grænsen for aktieindkomst og pensionsindbetalinger før nytår, forskudsopgørelsen i november og årsopgørelsen i marts. Hver påmindelse kan skjules resten af året.',
        'Bruger du Økonomis i Safari på iPhone eller iPad, viser Oversigt nu, hvordan du lægger appen på hjemmeskærmen – Safari kan selv slette dine tal efter 7 dage uden brug, men ikke i appen. I Safari minder siden dig også om backup efter 7 dage i stedet for 30.',
        'Klar til 2027: den 1. januar skifter satserne og grænserne af sig selv – fx ASK-loftet til 179.300 kr. og grænsen for aktieindkomst til 89.600 kr. Skattegrænse starter et nyt år, og dine tal for 2026 bliver gemt.',
        'Faste udgifter tæller med af sig selv: sæt flueben ved husleje, abonnementer og andre faste regninger i Budget, så skal du kun skrive det, der svinger, ind. "Denne måned" står nu også på Oversigt.',
        'Lær kan nu prøves, ikke kun læses: træk i skyderne og se, hvad Eksempel A/S – eller dit eget selskab – er værd i en simpel model, regn P/E og direkte afkast ud under Nøgletal, og tag "Test dig selv" nederst på hver side.'
    ]},
    {date: '2026-12-04', items: [
        'Fundamental analyse har fået et afsnit om, hvad en aktie er værd – med en simpel model, du kan regne efter – og begge Lær-sider har nu kilder til videre læsning.',
        'Skriv dine udgifter ind i Budget: under "Denne måned" ser du for hver kategori, hvor meget af budgettet der er brugt – og tydeligt, når en kategori er over.'
    ]},
    {date: '2026-12-03', items: [
        'Nyt under Værktøjer: Lær. Her finder du Tips & viden og to nye sider for begyndere om fundamental og teknisk analyse – med eksempler og små grafer.',
        'Nyt udseende, bygget til telefonen og med mørkt tema først. Nettoformuen står på et farvet kort øverst, dine mål vises som ringe, og hver kategori har sin egen farve.',
        'På Formue ligger dine kategorier som kort i en tegnebog. På telefonen trykker du på et kort for at folde det ud.',
        'Nyt app-ikon i ametyst. Under Indstillinger › Udseende og app kan du vælge Ametyst, Midnat eller Hvid, før du lægger appen på hjemmeskærmen.'
    ]},
    {date: '2026-10-17', items: [
        'Opsparing og afkast i Månedsoverblik: hvor meget af din fremgang der kom fra det, du sparer op, og hvor meget fra markedet.'
    ]},
    {date: '2026-10-16', items: [
        'Vælg dine værktøjer: skjul dem, du ikke bruger, under Indstillinger › Værktøjer.',
        'Slet alle data og start forfra under Indstillinger › Data og backup.'
    ]},
    {date: '2026-10-15', items: [
        'Månedsstatus på telefonen springer de felter over, der var 0 sidst – fx friværdi, hvis du ingen har.',
        'Under dine mål på Oversigt står nu, hvornår du når dem i dit tempo.',
        'I januar ser Oversigt tilbage på dit forrige år: hvor meget formuen steg, din bedste måned og porteføljens afkast.'
    ]},
    {date: '2026-10-14', items: [
        'Vælg, hvilke kort Oversigt viser, og i hvilken rækkefølge – under Tilpas oversigt.',
        'Fortryd en månedsstatus lige efter, du har gemt den.',
        'Indstillinger er delt i fire grupper, så det er nemmere at finde rundt.',
        'Små kurver over de seneste 12 måneder i nøgletallene på Formue og Oversigt.',
        'Kortere datoer i historiktabellerne på telefonen.'
    ]},
    {date: '2026-10-13', items: [
        'Månedsstatus på telefonen ét felt ad gangen – "Uændret" er ét tryk.',
        'Stryg til siden for at skifte måned i Månedsoverblik.',
        'Tryk på et kort eller en søjle på Oversigt for at se tallene bag.',
        'Skjul et skridt i Næste skridt med ×.'
    ]},
    {date: '2026-10-10', items: [
        'Dit år i farver: årets måneder som grønne og røde felter i Månedsoverblik.',
        'Forklaringerne på kortene ligger bag et "?" i hjørnet.',
        'Mere kompakt på telefonen.'
    ]},
    {date: '2026-10-09', items: [
        'Skriv en note på en månedsstatus – den vises på grafen i Formue.',
        'En kort opsummering, når du har gemt en månedsstatus.',
        'Månedsstatus advarer, hvis et tal ligner en tastefejl, fx et nul for meget.',
        'Tastaturgenveje på computeren – tryk ? for at se dem.'
    ]},
    {date: '2026-10-08', items: [
        'Skjul beløb: øjet øverst slører alle beløb.',
        'Træk arkene i bundmenuen ned for at lukke dem.',
        'Besked, når en ny version af Økonomis er klar.'
    ]},
    {date: '2026-10-05', items: [
        'Bundmenu på telefonen med Trackers, + Status, Værktøjer og Mere.',
        'Kodelås med Face ID eller fingeraftryk.',
        'Læg påmindelsen om månedsstatus i din kalender.'
    ]}
];

const NEWS_SEEN_KEY = 'newsSeen';

/** Husker, at alle nyheder er set. */
function markNewsSeen(){
    try{ localStorage.setItem(NEWS_SEEN_KEY, WHATS_NEW[0].date); } catch(e){}
}

/**
 * Åbner listen. Nyhederne, der var nye, da siden blev åbnet, er mærket "Ny".
 * @param {string[]} [fresh] datoerne på de nye nyheder
 */
function openWhatsNew(fresh = []){
    markNewsSeen();
    const longDate = iso => new Date(iso + 'T00:00:00').toLocaleDateString('da-DK', {day: 'numeric', month: 'long', year: 'numeric'});
    openDialog({
        title: 'Nyt i Økonomis',
        content: el('div', {className: 'whats-new'}, WHATS_NEW.map(entry => el('section', {className: 'whats-new-entry'}, [
            el('h3', {className: 'whats-new-date'}, [longDate(entry.date),
                fresh.includes(entry.date) ? el('span', {className: 'whats-new-tag', textContent: 'Ny'}) : '']),
            el('ul', {}, entry.items.map(text => el('li', {textContent: text})))
        ])))
    });
}

// Efter en opdatering: én besked med "Se nyt". Med kodelås først, når appen er låst op.
document.addEventListener('DOMContentLoaded', () => {
    let lastSeen = null;
    try{ lastSeen = localStorage.getItem(NEWS_SEEN_KEY); } catch(e){}
    const fresh = unseenNews(WHATS_NEW, lastSeen, hasUserData());
    if(!fresh.length){ if(!lastSeen) markNewsSeen(); return; }
    const announce = () => {
        markNewsSeen();
        const count = fresh.reduce((n, e) => n + e.items.length, 0);
        notify(`Økonomis er opdateret med ${count === 1 ? 'en nyhed' : count + ' nyheder'}.`, {
            actionLabel: 'Se nyt', onAction: () => openWhatsNew(fresh.map(e => e.date)), duration: 10000
        });
    };
    const root = document.documentElement;
    if(!root.classList.contains('is-locked')){ announce(); return; }
    const watch = new MutationObserver(() => {
        if(root.classList.contains('is-locked')) return;
        watch.disconnect();
        announce();
    });
    watch.observe(root, {attributes: true, attributeFilter: ['class']});
});
