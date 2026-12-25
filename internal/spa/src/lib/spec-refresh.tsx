import { createContext, useContext, type ReactNode } from 'react'

/** Bumped by `kaizengo dev` after app YAML/spec changes reload the API. */
const SpecRevisionContext = createContext(0)

export function SpecRevisionProvider({
  revision,
  children,
}: {
  revision: number
  children: ReactNode
}) {
  return <SpecRevisionContext.Provider value={revision}>{children}</SpecRevisionContext.Provider>
}

export function useSpecRevision(): number {
  return useContext(SpecRevisionContext)
}
