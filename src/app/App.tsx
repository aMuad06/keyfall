import { Cable, Settings } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { KeyboardMirror } from '@/components/KeyboardMirror'

// Placeholder range until Milestone 2 adds device profiles and calibration.
const PREVIEW_LOWEST = 36
const PREVIEW_COUNT = 49

export function App() {
  return (
    <div className="flex h-full flex-col">
      <header className="drag-region flex h-12 shrink-0 items-center justify-between border-b pl-24 pr-3">
        <span className="font-display text-[15px] font-semibold tracking-tight">Keyfall</span>
        <div className="no-drag flex items-center gap-3">
          <span className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <span className="size-2 rounded-full bg-muted-foreground/50" aria-hidden />
            No keyboard
          </span>
          <Button variant="ghost" size="icon" aria-label="Settings" disabled>
            <Settings />
          </Button>
        </div>
      </header>

      <main className="flex min-h-0 flex-1 items-center justify-center p-8">
        <Card className="w-full max-w-md">
          <CardHeader>
            <div className="mb-2 flex size-10 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
              <Cable className="size-5" />
            </div>
            <CardTitle className="text-xl">Connect your keyboard</CardTitle>
            <CardDescription className="text-[15px] leading-relaxed">
              Plug in the Nektar Impact GX49 over USB. Keyfall will find it automatically.
            </CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Device detection arrives in the next milestone.
          </CardContent>
        </Card>
      </main>

      <KeyboardMirror lowest={PREVIEW_LOWEST} count={PREVIEW_COUNT} className="h-40 w-full shrink-0" />
    </div>
  )
}
