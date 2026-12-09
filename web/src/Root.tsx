// Three views, picked by the URL hash: the architecture canvas (default), the
// cartoon stage that follows live sessions (#stage) and the Run Debugger (#debug).

import { lazy, Suspense, useEffect, useState } from 'react'

const Architecture = lazy(() => import('./arch/ArchitectureApp'))
const Stage = lazy(() => import('./App'))
const Debugger = lazy(() => import('./debug/DebugApp'))

export default function Root() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const on = () => setHash(location.hash)
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  const view = hash === '#stage' ? <Stage /> : hash === '#debug' ? <Debugger /> : <Architecture />
  return <Suspense fallback={null}>{view}</Suspense>
}
