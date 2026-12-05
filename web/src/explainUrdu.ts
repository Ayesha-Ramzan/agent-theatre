import type { ToolCategory } from '../../shared/events'
import type { Scene, Step } from './scene'

type Explanation = { title: string; body: string }

const STEP_COPY: Record<Exclude<Step, 'act'>, Explanation> = {
  idle: {
    title: 'Intezaar',
    body: 'Abhi koi kaam nahi chal raha. Claude Code mein prompt likhein. Yahan se loop shuru hota nazar aayega.',
  },
  prompt: {
    title: '1 · Aap ka prompt aaya',
    body: 'Aap ka paigham guftagu mein shamil hota hai. Har model request ke saath zaroori guftagu dobara bheji jati hai.',
  },
  context: {
    title: '2 · Context tayar ho raha hai',
    body: 'Claude Code model ke liye system prompt, CLAUDE.md, memory files, tools ki list aur skills ka chhota taaruf jama karta hai.',
  },
  think: {
    title: '3 · Soch raha hai',
    body: 'Model context parh kar faisla karta hai ke jawab de ya koi tool chalaye. Yahan sochne ka qadam dikhaya jata hai.',
  },
  observe: {
    title: '5 · Nateeja parh raha hai',
    body: 'Tool ka nateeja guftagu mein shamil hota hai. Model usay parh kar agla qadam chunta hai. Kaam poora hone tak yeh loop chalta rehta hai.',
  },
  answer: {
    title: '6 · Jawab',
    body: 'Kaam poora hone par Claude woh jawab likhta hai jo aap terminal mein dekhte hain.',
  },
}

const TOOL_COPY: Record<ToolCategory, { action: string; body: string }> = {
  read: { action: 'code parhna', body: 'Claude Read, Grep ya Glob se file ka text mangta hai taake code samajh sake.' },
  write: { action: 'tabdeeli karna', body: 'Edit ya Write tool code mein tabdeeli karta hai. Aap badla hua code diff mein dekh sakte hain.' },
  terminal: { action: 'terminal', body: 'Claude shell mein command chalata hai, jaise tests, build ya git. Command ka output model ko milta hai.' },
  web: { action: 'web dekhna', body: 'Claude web par talash kar sakta hai ya kisi page ka text context mein la sakta hai.' },
  skill: { action: 'skill load karna', body: 'Relevant skill ki poori hidayaat SKILL.md se context mein load hoti hain.' },
  agent: { action: 'helper bhejna', body: 'Claude ek subagent ko apne context ke saath khaas kaam deta hai. Helper chhota khulasa wapas bhejta hai.' },
  plan: { action: 'plan banana', body: 'Claude lamba kaam chhote steps mein baantta hai aur poore hue steps mark karta hai.' },
  ask: { action: 'aap se poochna', body: 'Jab faisla aap ka ho, Claude ruk kar aap se sawal karta hai.' },
  mcp: { action: 'MCP', body: 'Claude MCP server ke zariye bahar ki app ka tool chalata hai. Tool ka nateeja model ko milta hai.' },
  other: { action: '', body: 'Claude ek tool chalata hai. Us ka nateeja model ko text ki soorat mein milta hai.' },
}

export function explainUrdu(scene: Scene): Explanation {
  if (scene.current && scene.current.agent !== 'main') {
    return {
      title: 'Helper kaam kar raha hai',
      body: 'Claude ne subagent ko apne context ke saath alag kaam diya hai. Helper apne tools chalata hai aur chhota khulasa wapas bhejta hai.',
    }
  }
  if (scene.step !== 'act') return STEP_COPY[scene.step]
  const { action, body } = TOOL_COPY[scene.category ?? 'other']
  return { title: action ? `4 · Tool chal raha hai: ${action}` : '4 · Tool chal raha hai', body }
}

export const URDU_STATION_COPY: Record<ToolCategory, { title: string; purpose: string }> = {
  read: { title: 'Kitabon ki almaari', purpose: 'Claude yahan Read, Grep aur Glob se aap ka code text ki soorat mein parhta hai.' },
  write: { title: 'Tabdeeli ki mez', purpose: 'Yahan Edit aur Write se code ki tabdeeliyan hoti hain. Har tabdeeli ka diff dekha ja sakta hai.' },
  terminal: { title: 'Terminal', purpose: 'Yahan tests, builds aur git commands chalti hain. In ka output model ko wapas milta hai.' },
  web: { title: 'Khidki', purpose: 'Claude WebSearch, WebFetch ya browser tools se web par jata hai. Page ka text context mein shamil hota hai.' },
  skill: { title: 'Skills ka dabba', purpose: 'Claude pehle skill ka chhota taaruf dekhta hai. Kaam se milti skill ki poori hidayaat yahan load hoti hain.' },
  agent: { title: 'Helper ka darwaza', purpose: 'Helper apne context ke saath alag kaam karta hai aur phir chhota khulasa bhejta hai.' },
  plan: { title: 'Plan board', purpose: 'Yahan kaam ki list aur plan mode lamba kaam track karne mein madad karte hain.' },
  ask: { title: 'Sawal ki jagah', purpose: 'Jab faisla aap ka ho, Claude yahan ruk kar aap se poochta hai.' },
  mcp: { title: 'Toolbox (MCP)', purpose: 'MCP se Claude Code GitHub, database aur Slack jaisi apps ke tools istemal kar sakta hai.' },
  other: { title: 'Toolbox', purpose: 'Yahan woh tools aate hain jin ki apni jagah nahi hai.' },
}
