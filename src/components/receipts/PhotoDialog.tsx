import { movePhoto, removePhoto, type PhotoGroup } from '@/lib/receipts/groups'
import { MAX_PHOTOS } from '@/lib/receipts/photos'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'

export function groupName(group: PhotoGroup, index: number): string {
  return group.store ? `Receipt ${index + 1}: ${group.store}` : `Receipt ${index + 1}`
}

interface Props {
  photo: number
  url: string
  groups: PhotoGroup[]
  onChange: (groups: PhotoGroup[]) => void
  onClose: () => void
}

/** One photo, larger, with the places it can go. */
export function PhotoDialog({ photo, url, groups, onChange, onClose }: Props) {
  const from = groups.findIndex((g) => g.photos.includes(photo))
  const choose = (next: PhotoGroup[]) => {
    onChange(next)
    onClose()
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-dvh grid-rows-[auto_minmax(0,1fr)_auto] overflow-y-auto"
      >
        <DialogTitle className="pr-8 font-display">
          {from >= 0 ? groupName(groups[from]!, from) : 'Photo'}
        </DialogTitle>
        {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
        <img src={url} alt="" className="mx-auto max-h-[50dvh] rounded-md object-contain" />
        <div className="grid gap-2">
          {groups.map((group, i) =>
            i === from ? null : (
              <Button
                key={i}
                variant="outline"
                className="h-11 justify-start"
                disabled={group.photos.length >= MAX_PHOTOS}
                onClick={() => choose(movePhoto(groups, photo, i))}
              >
                <span className="truncate">Move to {groupName(group, i)}</span>
              </Button>
            )
          )}
          {(groups[from]?.photos.length ?? 0) > 1 && (
            <Button
              variant="outline"
              className="h-11 justify-start"
              onClick={() => choose(movePhoto(groups, photo, null))}
            >
              Make it a separate receipt
            </Button>
          )}
          <Button
            variant="ghost"
            className="h-11 justify-start text-destructive"
            onClick={() => choose(removePhoto(groups, photo))}
          >
            Remove photo
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
