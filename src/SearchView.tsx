import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { durationsMatch, formatTime } from './types';
import type { Song } from './types';
import { invoke } from './commands';

export interface SearchRequest {
  keyword: string;
  nonce: number;
}

export default memo(function SearchView({
  playingDuration,
  canMatch,
  currentKey,
  selectedSongs,
  onSelectSongs,
  onClearSelection,
  onApplied,
  onClearError,
  onError,
  autoSearch,
}: {
  playingDuration: number;
  canMatch: boolean;
  currentKey: string;
  selectedSongs: Song[];
  onSelectSongs: (songs: Song[], selected: boolean) => void;
  onClearSelection: () => void;
  onApplied: () => void;
  onClearError: () => void;
  onError: (error: unknown) => void;
  autoSearch: SearchRequest | null;
}) {
  const [query, setQuery] = useState(autoSearch?.keyword ?? '');
  const [results, setResults] = useState<Song[]>([]);
  const [commentCounts, setCommentCounts] = useState<Record<number, number | null>>({});
  const [searched, setSearched] = useState(false);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);
  const searchId = useRef(0);
  const lastAutoNonce = useRef<number | null>(null);

  const searchSongs = useCallback(
    async (rawKeyword: string) => {
      const keyword = rawKeyword.trim();
      if (!keyword) return;
      const id = ++searchId.current;
      setSearching(true);
      onClearError();
      setSearched(false);
      try {
        const songs = await invoke('search_songs', { keyword });
        if (id === searchId.current) {
          setResults(songs);
          setSearched(true);
        }
      } catch (e) {
        if (id === searchId.current) onError(e);
      } finally {
        if (id === searchId.current) setSearching(false);
      }
    },
    [onClearError, onError],
  );

  useEffect(() => {
    if (!autoSearch || lastAutoNonce.current === autoSearch.nonce) return;
    lastAutoNonce.current = autoSearch.nonce;
    setQuery(autoSearch.keyword);
    if (autoSearch.keyword) {
      void searchSongs(autoSearch.keyword);
    } else {
      searchId.current++;
      setSearching(false);
      setSearched(false);
      setResults([]);
    }
  }, [autoSearch, searchSongs]);

  // 评论数只对进入视口的歌曲取：一次搜索不该打出几十个网易云请求
  const askedCounts = useRef(new Set<number>());
  const requestCount = useCallback(async (songId: number) => {
    if (askedCounts.current.has(songId)) return;
    askedCounts.current.add(songId);
    let count: number | null = null;
    try {
      count = await invoke('get_song_comment_count', { songId });
    } catch {
      /* Keep the song selectable if counts fail. */
    }
    setCommentCounts((previous) => ({ ...previous, [songId]: count }));
  }, []);

  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const songId = Number((entry.target as HTMLElement).dataset.songId);
          if (songId) void requestCount(songId);
        }
      },
      { rootMargin: '240px' },
    );
    for (const row of list.children) observer.observe(row);
    return () => observer.disconnect();
  }, [results, selectedSongs, requestCount]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await searchSongs(query);
  }

  async function mergeMatches() {
    if (!currentKey || busy || !selectedSongs.length) return;
    setBusy(true);
    onClearError();
    try {
      await invoke('set_song_matches', { key: currentKey, songs: selectedSongs });
      onApplied();
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3.5">
      <div className="flex shrink-0 flex-col gap-1 px-1">
        <h1 className="m-0 text-xl font-bold">搜索匹配</h1>
        <p className="m-0 text-xs text-muted-foreground">
          选择与当前播放一致的歌曲版本
          {playingDuration > 0 ? ` · 当前时长 ${formatTime(playingDuration)}` : ''}
        </p>
      </div>
      <form onSubmit={(e) => void handleSubmit(e)} className="flex shrink-0 items-center gap-2">
        <div className="relative flex-1">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            aria-label="搜索歌名或歌手"
            className="h-12 pl-10 text-base"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索歌名、歌手"
            type="search"
            inputMode="search"
            enterKeyHint="search"
          />
        </div>
        <Button type="submit" className="h-12 px-5" disabled={searching || !query.trim()}>
          {searching ? '搜索中…' : '搜索'}
        </Button>
      </form>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <p className="m-0 flex-1 min-w-0 text-xs text-muted-foreground">
          勾选多首可合并弹幕 · 已选{' '}
          <span className="font-semibold text-foreground tabular-nums">{selectedSongs.length}</span> 首
        </p>
        <Button variant="outline" className="h-10" disabled={!selectedSongs.length || busy} onClick={onClearSelection}>
          清空
        </Button>
        <Button
          className="h-10"
          disabled={!canMatch || busy || !selectedSongs.length}
          onClick={() => void mergeMatches()}
        >
          {busy ? '应用中…' : '应用选择'}
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div ref={listRef} className="flex flex-col gap-2.5">
          {searching && (
            <p role="status" className="py-8 text-center text-sm text-muted-foreground">
              正在搜索歌曲版本…
            </p>
          )}
          {!searching && (
            <SearchResults
              songs={results}
              selectedSongs={selectedSongs}
              onSelect={onSelectSongs}
              commentCounts={commentCounts}
              playingDuration={playingDuration}
              disabled={!canMatch || busy}
            />
          )}
          {!searching && !searched && (
            <p className="py-8 text-center text-sm text-muted-foreground">输入歌名或歌手，查找这首歌的评论</p>
          )}
          {!searching && searched && !results.length && (
            <p className="py-8 text-center text-sm text-muted-foreground">没有找到歌曲，试试更短的关键词</p>
          )}
        </div>
      </div>
    </div>
  );
});

const SearchResults = memo(function SearchResults({
  songs,
  selectedSongs,
  onSelect,
  commentCounts,
  playingDuration,
  disabled,
}: {
  songs: Song[];
  selectedSongs: Song[];
  onSelect: (songs: Song[], selected: boolean) => void;
  commentCounts: Record<number, number | null>;
  playingDuration: number;
  disabled: boolean;
}) {
  const selected = useMemo(() => new Set(selectedSongs.map((song) => song.songId)), [selectedSongs]);
  const visibleSongs = useMemo(() => {
    const resultIds = new Set(songs.map((result) => result.songId));
    return [...selectedSongs.filter((song) => !resultIds.has(song.songId)), ...songs];
  }, [selectedSongs, songs]);

  return visibleSongs.map((song) => {
    const isSelected = selected.has(song.songId);
    const count = commentCounts[song.songId];
    return (
      <Card
        key={song.songId}
        data-song-id={song.songId}
        className="shrink-0 py-0 [contain-intrinsic-size:auto_92px] [content-visibility:auto]"
      >
        <CardContent className="flex items-center gap-3.5 p-4">
          <Checkbox
            aria-label={`选择 ${song.name} · ${song.album}`}
            className="size-5"
            checked={isSelected}
            disabled={disabled}
            onCheckedChange={(checked) => onSelect([song], checked === true)}
          />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="m-0 truncate text-sm font-semibold text-foreground">{song.name}</p>
            <p className="m-0 truncate text-xs text-muted-foreground">
              {[song.artists, song.album].filter(Boolean).join(' · ')}
            </p>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span className="tabular-nums">{song.duration > 0 ? formatTime(song.duration) : '时长未知'}</span>
              {durationsMatch(song.duration, playingDuration) && <Badge>时长一致</Badge>}
              <span className="tabular-nums">
                {count === undefined
                  ? '评论数加载中…'
                  : count === null
                    ? '评论数暂不可用'
                    : `${count.toLocaleString()} 条评论`}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>
    );
  });
});
