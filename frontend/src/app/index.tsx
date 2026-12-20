import '@fontsource-variable/ibm-plex-sans'
import './styles/base.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toast } from '@/shared/ui'
import { SessionGate } from './session/SessionGate'
import { Workspace } from './layout/Workspace'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SessionGate>
      {(user, logout, refreshUser) => (
        <Workspace user={user} logout={logout} refreshUser={refreshUser} />
      )}
    </SessionGate>
    <Toast />
  </StrictMode>,
)
