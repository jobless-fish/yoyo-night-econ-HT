// 홈 맨 아래 챗봇 칸. 닫혀 있을 땐 기본 질문이 흐르는 알약, 누르면 열리며 대화한다.
// 대화 엔진은 ./engine.ts 의 yoring 을 쓴다 (없으면 기본 질문만).
import { useEffect, useRef, useState } from 'react';
import { BotIcon } from '../icons/BotIcon';
import { Cross2Icon, MagnifyingGlassIcon, ArrowRightIcon } from '../icons/uicons';
import { ASK_TIMEOUT_MS, STARTERS, appLink, yoring, type ChatEngine, type ChatMsg, type ChatReply } from './engine';

const HELLO: ChatMsg = { me: false, text: '무엇이 궁금하세요? 아래 버튼을 누르거나 직접 물어보세요.' };
const HELLO_BUTTONS: ChatMsg = { me: false, text: '무엇이 궁금하세요? 아래 버튼을 눌러 주세요.' };

export function NightChat({ engine = yoring }: { engine?: ChatEngine | null }) {
  const [open, setOpen] = useState(false), [closing, setClosing] = useState(false), [typing, setTyping] = useState(false);
  const [msgs, setMsgs] = useState<ChatMsg[]>([]), [text, setText] = useState('');
  const box = useRef<HTMLDivElement>(null), body = useRef<HTMLDivElement | null>(null), timers = useRef<number[]>([]), pending = useRef<AbortController | null>(null);
  const clearTimers = () => { timers.current.forEach(t => clearTimeout(t)); timers.current = []; };
  useEffect(() => () => { clearTimers(); pending.current?.abort(); }, []);
  useEffect(() => {
    const b = box.current; if (b) b.scrollTo({ top: b.scrollHeight, behavior: 'smooth' });
    if (open && (typing || msgs.length > 1)) body.current?.closest('section')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [msgs.length, typing]);
  const busy = typing;
  const botSay = (r: ChatReply, wait = 650) => { setTyping(true); timers.current.push(window.setTimeout(() => { setTyping(false); setMsgs(m => [...m, { ...r, me: false }]); }, wait)); };
  const openChat = () => { clearTimers(); setClosing(false); setTyping(false); setOpen(true); setMsgs(m => m.length ? m : [engine ? HELLO : HELLO_BUTTONS]); };
  const closeChat = () => {
    if (closing) return; clearTimers(); pending.current?.abort(); setTyping(false);
    const b = body.current; if (b) b.style.setProperty('--chat-h', b.scrollHeight + 'px');
    setClosing(true); timers.current.push(window.setTimeout(() => { setOpen(false); setClosing(false); }, 560));
  };
  const askStarter = (key: string) => {
    const s = STARTERS.find(x => x.key === key); if (!s || busy) return;
    if (!open) openChat();
    setMsgs(m => [...(m.length ? m : [engine ? HELLO : HELLO_BUTTONS]), { me: true, text: s.q }]);
    botSay(s.reply, open ? 650 : 900);
  };
  const send = async () => {
    const q = text.trim(); if (!q || !engine || busy) return;
    setText(''); const history = [...msgs, { me: true, text: q }]; setMsgs(history); setTyping(true);
    const ac = new AbortController(); pending.current = ac;
    const t = window.setTimeout(() => ac.abort(), ASK_TIMEOUT_MS);
    try {
      const r = await engine.ask(q, history, ac.signal);
      if (ac.signal.aborted) throw new Error('timeout');
      const list = Array.isArray(r) ? r : [r];
      setMsgs(m => [...m, ...list.map(x => ({ ...x, me: false }))]);
    } catch {
      if (pending.current === ac) setMsgs(m => [...m, { me: false, text: ac.signal.aborted ? `${engine.title}이 지금 답이 늦어요. 잠시 후 다시 물어봐 주세요.` : `${engine.title}이 지금 답하지 못했어요. 잠시 후 다시 물어봐 주세요.` }]);
    } finally { clearTimeout(t); if (pending.current === ac) { pending.current = null; setTyping(false); } }
  };
  const title = engine?.title ?? '야간 안내';
  return <section className={'ld-chat' + (open ? ' open' : '') + (closing ? ' closing' : '')} aria-label={title}>
    <div className="ld-chat-bar" onClick={() => { if (!open) openChat(); }}>
      <span className="ld-spark" aria-hidden="true"><BotIcon/></span>
      <div className="ld-chat-slot">{open ? <div className="ld-chat-title">{title} <small>{engine ? '버튼을 누르거나 직접 물어보세요' : '버튼을 눌러 물어보세요'}</small></div>
        : <div className="ld-ticker"><div className="ld-track">{[0, 1].map(g => <span key={g} className="ld-tgroup" aria-hidden={g ? true : undefined}>{STARTERS.map(s => <button key={s.key} tabIndex={g ? -1 : 0} onClick={e => { e.stopPropagation(); askStarter(s.key); }}>{s.label}</button>)}</span>)}</div></div>}</div>
      <button className="ld-chat-go" aria-expanded={open} aria-label={open ? `${title} 접기` : `${title} 열기`} onClick={e => { e.stopPropagation(); open ? closeChat() : openChat(); }}>{open ? <Cross2Icon width={20} height={20}/> : <MagnifyingGlassIcon width={20} height={20}/>}</button>
    </div>
    {open && <div className="ld-chat-body" ref={el => { body.current = el; if (el && !el.style.getPropertyValue('--chat-h')) el.style.setProperty('--chat-h', el.scrollHeight + 'px'); }}>
      <div className="ld-msgs" ref={box} aria-live="polite">{msgs.map((m, i) => <p key={i} className={m.me ? 'me' : 'bot'}>{m.text}{(m.href || m.app) && <span className="ld-links">{m.app && <a className="ld-app" href={appLink(m.app)} target="_blank" rel="noopener noreferrer">{m.app.name} 앱 열기 ›</a>}{m.href && <a href={m.href} target="_blank" rel="noopener noreferrer">서울시 안내 보기 ›</a>}</span>}</p>)}{typing && <p className="bot typing" aria-label="답을 쓰는 중"><i/><i/><i/></p>}</div>
      <div className="ld-asks">{STARTERS.map(s => <button key={s.key} disabled={busy} onClick={() => askStarter(s.key)}>{s.label}</button>)}</div>
      {engine && <form className="ld-input" onSubmit={e => { e.preventDefault(); send(); }}>
        <input value={text} onChange={e => setText(e.target.value)} placeholder={engine.placeholder ?? '궁금한 걸 물어보세요'} aria-label={`${title}에게 물어보기`} maxLength={300}/>
        <button type="submit" disabled={!text.trim() || busy} aria-label="보내기"><ArrowRightIcon width={18} height={18}/></button>
      </form>}
    </div>}
  </section>;
}
