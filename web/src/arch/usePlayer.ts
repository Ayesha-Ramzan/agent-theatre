// Playback for a list of Steps, shared by the simulator and the log replay.
// A step with a gate blocks playback until it is approved or denied.

import { useCallback, useEffect, useState } from 'react'
import type { Step } from './model'
import { denySteps } from './scenarios'

const STEP_MS = 1500

export function usePlayer() {
  const [base, setBase] = useState<Step[]>([])
  const [steps, setSteps] = useState<Step[]>([])
  const [index, setIndex] = useState(-1)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState<1 | 2>(1)
  const [approved, setApproved] = useState<Set<string>>(new Set())
  const [live, setLive] = useState(false)

  const step = index >= 0 ? steps[index] : undefined
  const waiting = Boolean(step?.gate && !approved.has(step.id) && !steps[index + 1]?.id.includes('-deny'))
  const atEnd = steps.length > 0 && index >= steps.length - 1

  const load = useCallback((next: Step[], autoplay: boolean, liveMode = false) => {
    setBase(next)
    setSteps(next)
    setApproved(new Set())
    setLive(liveMode)
    // live sessions start "in the present"; history stays scrubbable
    setIndex(liveMode ? next.length - 1 : autoplay && next.length ? 0 : -1)
    setPlaying(autoplay)
  }, [])

  /** live mode: new steps arrived */
  const append = useCallback((next: Step[]) => {
    setBase(next)
    setSteps(next)
  }, [])

  useEffect(() => {
    if (!playing || waiting) return
    if (atEnd || !steps.length) {
      if (!live) setPlaying(false) // live: keep waiting for new steps
      return
    }
    // live: catch up quickly when many steps arrive at once
    const lag = steps.length - 1 - index
    const ms = live ? (lag > 20 ? 60 : lag > 6 ? 300 : 900) : STEP_MS
    const t = setTimeout(() => setIndex((i) => i + 1), ms / speed)
    return () => clearTimeout(t)
  }, [playing, waiting, atEnd, index, speed, steps.length, live])

  return {
    steps,
    index,
    step,
    playing,
    speed,
    waiting,
    live,
    setSpeed,
    load,
    append,
    play: () => {
      if (!steps.length) return
      if (atEnd && !live) {
        // replay from the top, forgetting earlier decisions
        setSteps(base)
        setApproved(new Set())
        setIndex(0)
      } else if (index < 0) setIndex(0)
      setPlaying(true)
    },
    pause: () => setPlaying(false),
    next: () => {
      setPlaying(false)
      if (!waiting) setIndex((i) => Math.min(i + 1, steps.length - 1))
    },
    prev: () => {
      setPlaying(false)
      setIndex((i) => Math.max(i - 1, 0))
    },
    seek: (i: number) => {
      setPlaying(false)
      // never jump past an unanswered gate
      const block = steps.findIndex((s, k) => s.gate && !approved.has(s.id) && k >= Math.max(index, 0) && k < i && !steps[k + 1]?.id.includes('-deny'))
      setIndex(block >= 0 ? block : i)
    },
    reset: () => {
      setSteps(base)
      setApproved(new Set())
      setIndex(-1)
      setPlaying(false)
    },
    approve: () => {
      if (!step) return
      setApproved((a) => new Set(a).add(step.id))
      setIndex(index + 1)
      setPlaying(true)
    },
    deny: () => {
      if (!step) return
      setSteps(denySteps(steps, index))
      setIndex(index + 1)
      setPlaying(true)
    },
  }
}
