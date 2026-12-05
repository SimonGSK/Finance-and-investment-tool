/**
 * @file Lær: det, man kan prøve selv på siderne.
 *  - "Prøv selv" i Fundamental analyse › Hvad er aktien værd: Gordons vækstmodel med skydere
 *    for krævet afkast og vækst, på Eksempel A/S eller dine egne tal (valuationModel i calc.js).
 *  - "Regn selv" i Tips & viden › Nøgletal: P/E, indtjeningsafkast, direkte afkast og
 *    udbyttegrad ud fra kurs, EPS og udbytte (priceRatios i calc.js).
 *  - "Test dig selv" nederst på hver Lær-side: spørgsmålene står i js/learn-quiz.js. Svarene
 *    gemmes kun på enheden, i localStorage ('learnQuiz'), og kommer ikke med i backuppen.
 * Det er generel viden: teksterne sammenligner kun tal og siger aldrig køb eller sælg.
 */

(function(){
    const NBSP = ' ';
    const MINUS = s => s.replace(/^-/, '−');
    const num = (n, max = 2, min = 0) => MINUS(new Intl.NumberFormat('da-DK', {minimumFractionDigits: min, maximumFractionDigits: max}).format(n));
    const pct = (fraction, max = 1) => num(fraction * 100, max) + NBSP + '%';
    const kr = n => num(n) + NBSP + 'kr.';

    /** Tallet i et talfelt (også "1,40" og regnestykker); tomt eller ugyldigt giver null. */
    function readField(input){
        const text = input.value.trim();
        if(!text) return null;
        return isPlainNumber(text) ? parseFloat(text) : parseAmount(text);
    }

    /** Følger et talfelt, mens der skrives - også et dansk tal eller et regnestykke, før feltet forlades. */
    function onFieldChange(input, fn){
        input.addEventListener('input', fn);
        input.addEventListener('calcpreview', fn);
    }

    /** En skærmlæser-besked, der først sendes, når man holder op med at skrive eller trække. */
    function announcer(node){
        let timer;
        return text => {
            clearTimeout(timer);
            timer = setTimeout(() => { node.textContent = text; }, 700);
        };
    }

    // ---------- Prøv selv: hvad er aktien værd? ----------

    const valueBox = document.getElementById('valueTry');
    if(valueBox){
        const EXAMPLE = {price: 28, cashFlow: 140, shares: 100};
        const MESSAGES = {
            missing: 'Skriv kurs, frie pengestrømme og antal aktier, så regner vi værdien ud.',
            cashFlow: 'Modellen kræver positive frie pengestrømme. Har selskabet ingen, kan den ikke sige noget om værdien.',
            shares: 'Antal aktier skal være mere end 0.',
            price: 'Kursen skal være mere end 0.',
            growth: 'Væksten skal være lavere end det krævede afkast.'
        };
        const $ = id => document.getElementById(id);
        const ownFields = {price: $('valuePrice'), cashFlow: $('valueCash'), shares: $('valueShares')};
        const sliders = [[$('valueReturn'), $('valueReturnOut')], [$('valueGrowth'), $('valueGrowthOut')]];
        const say = announcer($('valueStatus'));
        let mode = 'example';

        const workingsRow = (label, sum, result) =>
            el('li', {}, [el('span', {}, [label, el('br'), sum]), el('strong', {textContent: result})]);

        function render(){
            sliders.forEach(([range, out]) => {
                const v = Number(range.value);
                range.style.setProperty('--p', (v - range.min) / (range.max - range.min) * 100 + '%');
                out.textContent = num(v, 1) + NBSP + '%';
                range.setAttribute('aria-valuetext', num(v, 1) + ' %');
            });
            const requiredReturn = Number(sliders[0][0].value) / 100;
            const growth = Number(sliders[1][0].value) / 100;
            const input = mode === 'example' ? EXAMPLE
                : Object.fromEntries(Object.entries(ownFields).map(([k, field]) => [k, readField(field)]));
            const res = valuationModel({...input, requiredReturn, growth});
            const ok = !res.error;
            $('valueDetails').hidden = !ok;
            $('valueImplied').hidden = !ok;
            if(!ok){
                $('valueResult').textContent = '–';
                $('valueVsPrice').textContent = MESSAGES[res.error];
                say(MESSAGES[res.error]);
                return;
            }
            const {price, cashFlow, shares} = input;
            $('valueResult').textContent = num(res.perShare, 2, 2) + NBSP + 'kr.';
            const diff = Math.round(Math.abs(res.vsPrice) * 100);
            const compare = diff === 0 ? 'Modellens værdi er tæt på kursen.'
                : `Modellens værdi ligger ${diff}${NBSP}% ${res.vsPrice > 0 ? 'over' : 'under'}.`;
            $('valueVsPrice').textContent = `Kursen er ${kr(price)} ${compare}`;
            say(`Værdi pr. aktie ${num(res.perShare, 2, 2)} kr. Kursen er ${num(price)} kr. ${compare}`);

            // Skalaen: fast for Eksempel A/S, så man kan se værdien flytte sig; ellers efter tallene.
            const max = mode === 'example' ? 80 : Math.max(res.perShare, price) * 1.25;
            $('valueGaugeFill').style.width = Math.min(100, res.perShare / max * 100) + '%';
            const tick = $('valueGaugeTick');
            tick.style.left = Math.min(100, price / max * 100) + '%';
            tick.firstElementChild.textContent = 'Kurs ' + num(price);

            const nextDigits = res.nextCashFlow < 10 ? 2 : 1;
            const nextText = num(res.nextCashFlow, nextDigits);
            const firmText = num(res.firmValue, res.firmValue < 100 ? 1 : 0);
            $('valueWorkings').replaceChildren(
                workingsRow('Næste års pengestrømme', `${num(cashFlow)} × ${num(1 + growth, 3, 2)}`, nextText + NBSP + 'mio.'),
                workingsRow('Værdi af selskabet', `${nextText} ÷ (${pct(requiredReturn)} − ${pct(growth)})`, firmText + NBSP + 'mio.'),
                workingsRow('Pr. aktie', `${firmText} ÷ ${num(shares)} mio. aktier`, num(res.perShare, 2, 2) + NBSP + 'kr.')
            );

            const g = res.impliedGrowth;
            const implied = g >= 0
                ? [`Kursen på ${kr(price)} svarer til `, el('strong', {textContent: pct(g)}), ' vækst om året for altid, ']
                : [`Kursen på ${kr(price)} svarer til, at pengestrømmene skrumper `, el('strong', {textContent: pct(-g)}), ' om året for altid, '];
            $('valueImplied').replaceChildren(el('strong', {textContent: 'Regn baglæns: '}), ...implied, `når du kræver ${pct(requiredReturn)} i afkast.`);
        }

        valueBox.querySelectorAll('.learn-seg button').forEach(btn => btn.addEventListener('click', () => {
            mode = btn.dataset.mode;
            valueBox.querySelectorAll('.learn-seg button').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
            $('valueOwnFields').hidden = mode !== 'own';
            $('valueOwnHint').hidden = mode !== 'own';
            render();
        }));
        sliders.forEach(([range]) => range.addEventListener('input', render));
        Object.values(ownFields).forEach(field => onFieldChange(field, render));
        render();
    }

    // ---------- Regn selv: P/E og direkte afkast ----------

    const ratioBox = document.getElementById('ratioTry');
    if(ratioBox){
        const $ = id => document.getElementById(id);
        const fields = [$('ratioPrice'), $('ratioEps'), $('ratioDps')];
        // Eksempel A/S. Sat her og ikke som value i HTML'en: et felt med en standardværdi fyldes ud
        // igen, når det efterlades tomt (ui.js), men her betyder et tomt udbyttefelt "intet udbytte".
        const DEFAULTS = ['28', '1.4', '0.7'];
        fields.forEach((f, i) => { f.value = DEFAULTS[i]; });
        const say = announcer($('ratioStatus'));

        function show(key, value, text, warn = false){
            const tile = ratioBox.querySelector(`[data-ratio="${key}"]`);
            tile.querySelector('.ratio-num').textContent = value;
            tile.querySelector('.ratio-say').textContent = text;
            tile.classList.toggle('is-warn', warn);
        }

        function render(){
            const [price, eps, dps] = fields.map(readField);
            const r = priceRatios(price, eps, dps);
            const loss = eps !== null && eps <= 0;
            const noPrice = !(price > 0);
            const noEps = eps === null;

            if(r.pe !== null) show('pe', num(r.pe, 1), `Du betaler ${num(r.pe, 1)} kr. for hver krone, selskabet tjener om året.`);
            else show('pe', '–', noPrice ? 'Skriv en kurs over 0.' : loss ? 'Giver ingen mening, når selskabet har underskud.' : 'Skriv indtjeningen pr. aktie.');

            if(r.earningsYield !== null) show('earningsYield', pct(r.earningsYield), r.earningsYield < 0
                ? 'Negativt: selskabet tabte penge.' : 'Overskuddet i forhold til kursen. Det samme som 1 ÷ P/E.');
            else show('earningsYield', '–', noPrice ? 'Skriv en kurs over 0.' : 'Skriv indtjeningen pr. aktie.');

            if(r.dividendYield === null) show('dividendYield', '–', noPrice ? 'Skriv en kurs over 0.' : 'Udbyttet kan ikke være negativt.');
            else if(r.dividendYield === 0) show('dividendYield', pct(0), 'Selskabet betaler ikke udbytte.');
            else show('dividendYield', pct(r.dividendYield, 2), `${num(r.dividendYield * 100, 2, 2)} kr. i udbytte om året for hver 100 kr., før skat.`);

            if(r.payout === null) show('payout', '–', loss ? 'Giver ingen mening, når selskabet har underskud.' : noEps ? 'Skriv indtjeningen pr. aktie.' : 'Udbyttet kan ikke være negativt.');
            else if(r.payout > 1) show('payout', pct(r.payout, 0), `Over 100${NBSP}%: selskabet udbetaler mere, end det tjener. Det kan ikke vare ved.`, true);
            else if(r.payout === 0) show('payout', pct(0), 'Selskabet beholder hele overskuddet.');
            else show('payout', pct(r.payout, 0), `Selskabet udbetaler ${pct(r.payout, 0)} af overskuddet og beholder resten.`);

            $('ratioReset').hidden = fields.every((f, i) => readField(f) === parseFloat(DEFAULTS[i]));
            say([...ratioBox.querySelectorAll('.ratio-tile')].map(t => `${t.querySelector('dt').textContent} ${t.querySelector('.ratio-num').textContent}`).join('. ') + '.');
        }

        fields.forEach(field => onFieldChange(field, render));
        $('ratioReset').addEventListener('click', () => {
            fields.forEach((f, i) => { f.value = DEFAULTS[i]; });
            render();
            fields[0].focus();
        });
        render();
    }

    // ---------- Test dig selv ----------

    const QUIZ_KEY = 'learnQuiz';
    const LETTERS = ['A', 'B', 'C', 'D'];
    const NUMBER_WORDS = {4: 'Fire', 5: 'Fem', 6: 'Seks'};
    const ICON_RIGHT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
    const ICON_WRONG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

    /** Teksten med årets satser sat ind ({ASK_TAX} -> "17") og fast mellemrum foran %. */
    const quizText = text => text.replace(/\{([A-Z_0-9]+)\}/g, (m, key) => RULE_TEXT[key] ? RULE_TEXT[key]() : m).replace(/ %/g, NBSP + '%');

    /** Et fingeraftryk af spørgsmålene, så gemte svar ikke bruges på nye spørgsmål. */
    function signature(questions){
        let h = 5381;
        for(const c of JSON.stringify(questions.map(q => [q.q, q.answer]))) h = (h * 33 + c.charCodeAt(0)) >>> 0;
        return h.toString(36);
    }

    function loadAll(){
        try{ return JSON.parse(localStorage.getItem(QUIZ_KEY)) || {}; } catch(e){ return {}; }
    }

    function stateFor(page, questions){
        const saved = loadAll()[page];
        const sig = signature(questions);
        if(saved && saved.sig === sig && Array.isArray(saved.answers) && saved.answers.length === questions.length){
            return {sig, answers: saved.answers, pos: Math.min(Math.max(0, saved.pos | 0), questions.length)};
        }
        return {sig, answers: questions.map(() => null), pos: 0};
    }

    function save(page, state){
        try{
            const all = loadAll();
            all[page] = state;
            localStorage.setItem(QUIZ_KEY, JSON.stringify(all));
        } catch(e){ /* privat vindue eller fuldt lager: testen virker bare uden at huske */ }
    }

    /** "Læs afsnit 5" - åbner og ruller til det afsnit, der forklarer svaret. */
    function readMoreButton(page, sectionId){
        const n = document.getElementById(sectionId)?.querySelector('.guide-num')?.textContent || '';
        return el('button', {type: 'button', className: 'link-btn', textContent: `Læs afsnit ${n}`, onclick: () => showLearnSection(page, sectionId)});
    }

    function progressBar(questions, state, current){
        return el('div', {className: 'quiz-progress', attrs: {'aria-hidden': 'true'}}, questions.map((q, i) => {
            const a = state.answers[i];
            return el('i', {className: a === null ? (i === current ? 'is-now' : '') : a === q.answer ? 'is-right' : 'is-wrong'});
        }));
    }

    function setupQuiz(section){
        const page = Number(section.dataset.quiz);
        const questions = LEARN_QUIZ[page];
        const box = section.querySelector('.quiz');
        const pill = section.querySelector('.quiz-pill');
        const state = stateFor(page, questions);
        const correct = questions.map(q => q.answer);

        function updatePill(){
            const s = quizScore(state.answers, correct);
            pill.hidden = s.answered === 0;
            pill.replaceChildren(...(s.done ? [`${s.right} af ${s.total} rigtige`]
                : [`${s.answered} af ${s.total}`, el('span', {className: 'visually-hidden', textContent: ' besvaret'})]));
        }

        function renderQuestion(i, focus){
            const q = questions[i];
            const qid = `quiz${page}q${i}`;
            const heading = el('h3', {className: 'quiz-q', id: qid, tabIndex: -1, textContent: quizText(q.q)});
            const feedback = el('div', {className: 'quiz-feedback', attrs: {role: 'status'}});
            const next = el('button', {type: 'button', className: 'btn btn-primary quiz-next', hidden: true,
                textContent: i === questions.length - 1 ? 'Se resultatet' : 'Næste spørgsmål',
                onclick: () => { state.pos = i + 1; save(page, state); render(true); }});
            const buttons = q.options.map((text, k) => el('button', {type: 'button', className: 'quiz-option',
                onclick: () => answer(k)}, [el('span', {className: 'quiz-letter', textContent: LETTERS[k]}), el('span', {textContent: quizText(text)})]));

            function showAnswer(chosen, announce){
                const right = chosen === q.answer;
                buttons.forEach((btn, k) => {
                    btn.disabled = true;
                    const isRight = k === q.answer, isChosen = k === chosen;
                    btn.classList.toggle('is-right', isRight);
                    btn.classList.toggle('is-wrong', isChosen && !isRight);
                    btn.classList.toggle('is-dim', !isRight && !isChosen);
                    if(isRight || isChosen){
                        btn.querySelector('.quiz-letter').innerHTML = isRight ? ICON_RIGHT : ICON_WRONG;
                        btn.append(el('span', {className: 'visually-hidden', textContent: isRight ? ' (rigtigt svar)' : ' (dit svar)'}));
                    }
                });
                feedback.className = 'quiz-feedback ' + (right ? 'is-right' : 'is-wrong');
                const fill = () => feedback.replaceChildren(
                    el('strong', {className: 'quiz-feedback-title', textContent: right ? 'Rigtigt!' : `Ikke helt – det rigtige svar er ${LETTERS[q.answer]}.`}),
                    el('span', {textContent: ' ' + quizText(q.why) + ' '}),
                    readMoreButton(page, q.see));
                // Status-feltet skal stå tomt på siden, før teksten kommer, for at skærmlæsere læser den op.
                if(announce) requestAnimationFrame(fill); else fill();
                next.hidden = false;
            }

            function answer(k){
                if(state.answers[i] !== null) return;
                state.answers[i] = k;
                save(page, state);
                showAnswer(k, true);
                box.querySelector('.quiz-progress').replaceWith(progressBar(questions, state, i));
                updatePill();
                next.focus();
            }

            const intro = el('p', {className: 'guide-text quiz-intro',
                textContent: `${NUMBER_WORDS[questions.length] || questions.length} spørgsmål om siden. At hente viden frem igen får den til at sidde bedre end at læse den igen.`});
            box.replaceChildren(intro, progressBar(questions, state, i),
                el('p', {className: 'quiz-count', textContent: `Spørgsmål ${i + 1} af ${questions.length}`}),
                heading,
                el('ul', {className: 'quiz-options', attrs: {'aria-labelledby': qid}}, buttons.map(b => el('li', {}, [b]))),
                feedback, next);
            if(state.answers[i] !== null) showAnswer(state.answers[i], false);
            if(focus) heading.focus();
        }

        function renderDone(focus){
            const s = quizScore(state.answers, correct);
            const score = el('p', {className: 'quiz-score', tabIndex: -1}, [String(s.right), ' ', el('span', {textContent: `af ${s.total} rigtige`})]);
            const text = s.right === s.total
                ? 'Alle rigtige. Tag testen igen om nogle dage – det er gentagelsen, der får det til at sidde.'
                : 'Læs afsnittene bag dem, du missede, og tag testen igen om nogle dage – det er gentagelsen, der får det til at sidde.';
            const review = el('ul', {className: 'quiz-review'}, questions.map((q, i) => {
                const right = state.answers[i] === q.answer;
                const icon = el('span', {className: 'quiz-review-icon'});
                icon.innerHTML = right ? ICON_RIGHT : ICON_WRONG;
                return el('li', {className: right ? 'is-right' : 'is-wrong'}, [icon, el('span', {}, [
                    el('span', {className: 'visually-hidden', textContent: right ? 'Rigtigt: ' : 'Forkert: '}),
                    quizText(q.short),
                    ...(right ? [] : [el('br'), readMoreButton(page, q.see)])
                ])]);
            }));
            const again = el('button', {type: 'button', className: 'btn quiz-next', textContent: 'Tag testen igen', onclick: () => {
                state.answers = questions.map(() => null);
                state.pos = 0;
                save(page, state);
                render(true);
            }});
            box.replaceChildren(
                el('div', {className: 'quiz-done'}, [score, progressBar(questions, state, -1), el('p', {className: 'quiz-done-text', textContent: text})]),
                review, again,
                el('p', {className: 'learn-hint quiz-saved', textContent: 'Dine svar gemmes kun på denne enhed.'}));
            if(focus) score.focus();
        }

        function render(focus = false){
            updatePill();
            if(state.pos >= questions.length) renderDone(focus);
            else renderQuestion(state.pos, focus);
        }
        render();
    }

    if(typeof LEARN_QUIZ !== 'undefined') document.querySelectorAll('.quiz-section[data-quiz]').forEach(setupQuiz);
})();
