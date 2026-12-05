/**
 * @file Spørgsmålene til "Test dig selv" nederst på hver Lær-side (1 = Tips & viden,
 * 2 = Fundamental analyse, 3 = Teknisk analyse). Siden viser dem i js/learn.js.
 *
 * Hvert spørgsmål: q (spørgsmålet), options (fire svar), answer (nummeret på det rigtige,
 * fra 0), why (forklaringen, der vises efter svaret), see (id på det afsnit, der forklarer det)
 * og short (en kort udgave til oversigten til sidst). {ASK_TAX} og lignende i teksten skiftes
 * ud med årets sats fra calc.js (de samme navne som data-rule).
 * Ændres spørgsmålene på en side, starter testen forfra for dem, der var i gang.
 */

const LEARN_QUIZ = {
    1: [
        {
            short: 'Hvorfor en buffer før du investerer',
            q: 'Hvorfor er det en god idé at have en buffer på en almindelig konto, før du investerer?',
            options: [
                'Fordi en buffer giver et højere afkast end aktier',
                'Så du ikke skal sælge, hvis du mangler penge – måske lige efter et fald',
                'Fordi banken kræver det, før du må åbne et depot',
                'Fordi kontanter aldrig mister værdi'
            ],
            answer: 1,
            why: 'Bufferen betaler de uventede regninger. Uden den kan du blive tvunget til at sælge dine aktier på et dårligt tidspunkt – fx lige efter et fald.',
            see: 'guideStart'
        },
        {
            short: 'Hvad 1 procentpoint i omkostninger koster',
            q: '100.000 kr. vokser med 7 % om året i 30 år og bliver til ca. 761.000 kr. Hvad bliver de til, hvis 1 procentpoint går til omkostninger, så afkastet er 6 %?',
            options: ['Ca. 735.000 kr.', 'Ca. 685.000 kr.', 'Ca. 380.000 kr.', 'Ca. 574.000 kr.'],
            answer: 3,
            why: '1,06 ganget med sig selv 30 gange er ca. 5,74, så det giver ca. 574.000 kr. – ca. 187.000 kr. mindre. Omkostningerne trækkes hvert år, og renters rente gør forskellen større og større.',
            see: 'guideStart'
        },
        {
            short: 'Hvad lagerbeskatning betyder',
            q: 'Hvad betyder lagerbeskatning?',
            options: [
                'Du betaler skat af årets stigning, også selvom du ikke har solgt',
                'Du betaler først skat, når du sælger',
                'Du betaler ingen skat, så længe pengene står på kontoen',
                'Du betaler skat af det beløb, du har sat ind'
            ],
            answer: 0,
            why: 'Lager gælder fx aktiesparekonto, pension og de fleste ETF\'er. Det modsatte er realisation: gevinsten beskattes først, når du sælger – som for almindelige aktier.',
            see: 'guideTax'
        },
        {
            short: 'Skatten på en aktiesparekonto',
            q: 'Hvor meget skat betaler du af årets afkast på en aktiesparekonto?',
            options: ['{AKT_TAX_LOW} %', '{ASK_TAX} %', '{AKT_TAX_HIGH} %', '{PAL_SKAT} %'],
            answer: 1,
            why: 'Aktiesparekontoen beskattes med {ASK_TAX} % af årets afkast hvert år. {AKT_TAX_LOW} og {AKT_TAX_HIGH} % er satserne for aktieindkomst på et almindeligt aktiedepot, og {PAL_SKAT} % er skatten af afkastet på pension.',
            see: 'guideAccounts'
        },
        {
            short: 'Direkte afkast for en aktie til 200 kr.',
            q: 'En aktie koster 200 kr. og betaler 6 kr. i udbytte om året. Hvad er det direkte afkast?',
            options: ['6 %', '33 %', '3 %', '0,3 %'],
            answer: 2,
            why: 'Direkte afkast = udbytte ÷ kurs = 6 ÷ 200 = 3 %. For hver 100 kr., du har investeret, får du 3 kr. i udbytte om året før skat.',
            see: 'guideMetrics'
        },
        {
            short: 'Hvorfor en bred indeksfond svinger mindre',
            q: 'Hvorfor svinger en bred global indeksfond typisk mindre end én enkelt aktie?',
            options: [
                'Den er garanteret mod tab',
                'Den ejer kun de mest stabile selskaber',
                'Den ejer mange selskaber, så deres op- og nedture udjævner hinanden',
                'Den handles kun én gang om dagen'
            ],
            answer: 2,
            why: 'Går ét selskab dårligt, betyder det kun lidt i en fond med tusindvis af selskaber i mange lande og brancher. Den kan stadig falde meget, når hele markedet falder – det fjerner spredning ikke.',
            see: 'guideRisk'
        }
    ],
    2: [
        {
            short: 'Kurs 50 kr. eller 2.000 kr.: hvad er dyrest?',
            q: 'Aktie A koster 50 kr., og aktie B koster 2.000 kr. Hvad kan du sige ud fra kursen alene?',
            options: [
                'A er billigst',
                'B er det største selskab',
                'Ingenting om, hvad der er dyrest – det afhænger af antal aktier og indtjening',
                'B er dyrest i forhold til overskuddet'
            ],
            answer: 2,
            why: 'Kursen er prisen på én aktie. Hele selskabets pris er markedsværdien: kurs × antal aktier. Og om prisen er høj eller lav, ser du først, når du sætter den i forhold til det, selskabet tjener – fx med P/E.',
            see: 'fundValue'
        },
        {
            short: 'P/E for en aktie til 150 kr., der tjener 10 kr.',
            q: 'En aktie koster 150 kr., og selskabet tjener 10 kr. pr. aktie om året. Hvad er P/E?',
            options: ['15', '1,5', '160', '1.500'],
            answer: 0,
            why: 'P/E = kurs ÷ indtjening pr. aktie = 150 ÷ 10 = 15. Du betaler 15 kr. for hver krone, selskabet tjener om året.',
            see: 'fundPrice'
        },
        {
            short: 'Hvorfor EV/EBITDA kan sammenligne selskaber med og uden gæld',
            q: 'Hvorfor kan EV/EBITDA sammenligne et selskab med meget gæld med et uden gæld, når P/E ikke kan?',
            options: [
                'Fordi EBITDA altid er større end overskuddet',
                'Fordi EV ikke afhænger af kursen',
                'Fordi selskaber med gæld ikke har et overskud',
                'Fordi gælden er regnet med i EV, og EBITDA er før renter'
            ],
            answer: 3,
            why: 'EV er prisen på hele selskabet inklusive gælden, og EBITDA er driften, før renterne er betalt. Så ingen af dem afhænger af, om selskabet er betalt med lån eller med ejernes penge. P/E ser kun på ejernes del.',
            see: 'fundPrice'
        },
        {
            short: 'Overskud, men ingen frie pengestrømme',
            q: 'Et selskab viser overskud år efter år, men har næsten ingen frie pengestrømme. Hvad tyder det på?',
            options: [
                'Selskabet er billigt i forhold til overskuddet',
                'Overskuddet bliver ikke til penge i kassen – et advarselstegn',
                'Selskabet har ingen gæld',
                'Ingenting – det er helt normalt'
            ],
            answer: 1,
            why: 'Overskuddet i regnskabet bygger på skøn, men penge på kontoen er svære at pynte på. Bliver overskuddet år efter år ikke til frie pengestrømme, er det et advarselstegn.',
            see: 'fundCash'
        },
        {
            short: 'Højere krævet afkast i modellen',
            q: 'I den simple model er Eksempel A/S værd 28,84 kr. pr. aktie, når du kræver 8 % i afkast. Hvad sker der med værdien, hvis du kræver 9 %?',
            options: ['Den stiger', 'Den falder', 'Den er uændret', 'Den bliver dobbelt så stor'],
            answer: 1,
            why: 'Pengestrømmene deles med (krævet afkast − vækst). Bliver det, du deler med, større, bliver værdien mindre: med 9 % og 3 % vækst er den ca. 24 kr. Kræver du mere for at tage risikoen, vil du betale mindre.',
            see: 'fundModel'
        },
        {
            short: 'Et usædvanligt højt direkte afkast',
            q: 'Et selskab har et direkte afkast på 9 %, mens lignende selskaber ligger omkring 3 %. Hvad er en mulig forklaring?',
            options: [
                'Selskabet er det mest lønsomme i branchen',
                'Udbyttet er skattefrit',
                'Selskabet har ingen gæld',
                'Kursen er faldet, fordi markedet venter, at udbyttet bliver skåret ned'
            ],
            answer: 3,
            why: 'Direkte afkast = udbytte ÷ kurs. Falder kursen, stiger det direkte afkast – også når faldet skyldes, at markedet tror, udbyttet bliver mindre. Se også på udbyttegraden: over 100 % kan ikke vare ved.',
            see: 'fundDividend'
        }
    ],
    3: [
        {
            short: 'Lukkekursen i et grønt lys',
            q: 'Et grønt lys har kroppen fra 100 til 104 kr. og en væge op til 108 kr. Hvad var lukkekursen?',
            options: ['100 kr.', '108 kr.', '104 kr.', 'Det kan man ikke se'],
            answer: 2,
            why: 'Grønt betyder, at kursen lukkede højere, end den åbnede. Kroppen går derfor fra åbning (100) op til lukning (104). Vægen op til 108 viser periodens højeste kurs.',
            see: 'techCandles'
        },
        {
            short: 'Hvad kendetegner en optrend',
            q: 'Hvad kendetegner en optrend?',
            options: ['Højere toppe og højere bunde', 'At kursen er steget i dag', 'At RSI er over 70', 'At volumen stiger hver dag'],
            answer: 0,
            why: 'En optrend er en række højere toppe og højere bunde. En enkelt dag med stigning siger ikke noget om trenden.',
            see: 'techTrend'
        },
        {
            short: 'Når kursen bryder op gennem en modstand',
            q: 'Kursen har flere gange vendt ned ved 100 kr. Nu bryder den op over. Hvad sker der ofte med niveauet ved 100 kr. bagefter?',
            options: [
                'Det forsvinder helt',
                'Det bliver til støtte',
                'Kursen skal altid tilbage under 100 kr.',
                'Det bliver til en modstand ved 200 kr.'
            ],
            answer: 1,
            why: 'Roller bytter: en brudt modstand bliver ofte til støtte – og omvendt. Men niveauerne er zoner, ikke garantier, og kursen kan sagtens falde igennem.',
            see: 'techLevels'
        },
        {
            short: 'Hvad et gyldent kryds er',
            q: 'Hvad er et gyldent kryds?',
            options: [
                'Når kursen når sit højeste niveau nogensinde',
                'Når RSI krydser 50',
                'Når volumen er dobbelt så høj som normalt',
                'Når 50-dages gennemsnittet krydser op over 200-dages gennemsnittet'
            ],
            answer: 3,
            why: 'Et gyldent kryds er, når det korte gennemsnit krydser op over det lange. Det kommer altid, efter at kursen er begyndt at stige, fordi gennemsnit halter efter kursen.',
            see: 'techMa'
        },
        {
            short: 'RSI over 70 i to uger',
            q: 'RSI har ligget over 70 i to uger. Hvad betyder det?',
            options: [
                'At kursen snart falder',
                'At kursen er steget meget på kort tid – ikke at den skal vende',
                'At aktien er dyr i forhold til overskuddet',
                'At der er handlet usædvanligt mange aktier'
            ],
            answer: 1,
            why: 'Over 70 kaldes overkøbt: kursen er steget hurtigt. I en stærk trend kan RSI ligge over 70 længe. RSI regnes kun ud fra kursen og siger intet om, hvad selskabet er værd.',
            see: 'techRsi'
        },
        {
            short: 'Det bedst dokumenterede mønster',
            q: 'Hvilket mønster i kurserne er bedst dokumenteret i forskningen?',
            options: [
                'Gyldent kryds og dødskryds',
                'At aktier stiger, når RSI kommer under 30',
                'Momentum: aktier, der er steget mest de seneste 3–12 måneder, har i gennemsnit klaret sig lidt bedre bagefter',
                'At daytradere slår markedet efter gebyrer'
            ],
            answer: 2,
            why: 'Momentum er fundet i mange lande og perioder (Jegadeesh og Titman, 1993), men effekten er lille, svinger og kan vende brat. Mange enkle regler med glidende gennemsnit holdt ikke, da de blev testet på nye data, og de fleste daytradere taber.',
            see: 'techLimits'
        }
    ]
};

if(typeof module !== 'undefined' && module.exports) module.exports = { LEARN_QUIZ };
