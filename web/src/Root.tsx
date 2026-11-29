// Two views, picked by the URL hash: the architecture canvas (default) and the
// cartoon stage that follows live sessions (#stage).

import { lazy, Suspense, useEffect, useState } from 'react'

const Architecture = lazy(() => import('./arch/ArchitectureApp'))
const Stage = lazy(() => import('./App'))

export default function Root() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const on = () => setHash(location.hash)
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  const stage = hash === '#stage'
  return (
    <Suspense fallback={null}>
      {stage ? (
        <>
          <a className="view-link" href="#architecture">← Architecture view</a>
          <Stage />
        </>
      ) : (
        <Architecture />
      )}
    </Suspense>
  )
}
