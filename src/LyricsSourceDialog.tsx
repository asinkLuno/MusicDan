import { useState } from 'react';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { formatTime } from './types';
import type { Song } from './types';

export default function LyricsSourceDialog({
  songs,
  selectedId,
  onSelect,
}: {
  songs: Song[];
  selectedId?: number;
  onSelect: (id: number) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="h-9">
          歌词来源
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>选择歌词来源</DialogTitle>
          <DialogDescription>从已合并评论的歌曲中选择背景歌词，弹幕保持合并显示。</DialogDescription>
        </DialogHeader>
        <div
          role="radiogroup"
          aria-label="歌词来源列表"
          className="flex max-h-72 w-full flex-col gap-1.5 overflow-y-auto"
        >
          {songs.map((song) => (
            <Button
              key={song.songId}
              variant={selectedId === song.songId ? 'default' : 'outline'}
              className="h-auto w-full justify-start px-4 py-3 text-left"
              onClick={() => {
                onSelect(song.songId);
                setOpen(false);
              }}
            >
              <span className="truncate">
                {song.name} · {song.artists} ({formatTime(song.duration)})
              </span>
            </Button>
          ))}
        </div>
        <DialogFooter>
          <DialogClose>取消</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
