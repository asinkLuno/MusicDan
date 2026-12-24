import '@fontsource-variable/figtree';
import '@fontsource-variable/azeret-mono';
import './index.css';
import {
  lazy,
  startTransition,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  ViewTransition,
} from 'react';
import { createRoot } from 'react-dom/client';
import { MessagesSquare, Search, Settings as SettingsIcon } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { Danmaku } from './Danmaku';
import { LyricsBackground } from './LyricsBackground';
import { MarqueeText } from './MarqueeText';
import { PlaybackControls } from './PlaybackControls';
import type { SearchRequest } from './SearchView';
import { trackKey } from './types';
import type { Song } from './types';
import { invoke } from './commands';
import { usePlayerState } from './usePlayerState';

const loadSearchView = () => import('./SearchView');
const loadSettingsView = () => import('./SettingsView');
const SearchView = lazy(loadSearchView);
const SettingsView = lazy(loadSettingsView);

const EMPTY_SONGS: Song[] = [];
const SAFE_AREA_STYLE = {
  paddingTop: 'max(env(safe-area-inset-top, 0px), var(--system-inset-top, 0px))',
  paddingBottom: 'max(env(safe-area-inset-bottom, 0px), var(--system-inset-bottom, 0px))',
  paddingLeft: 'max(env(safe-area-inset-left, 0px), var(--system-inset-left, 0px))',
  paddingRight: 'max(env(safe-area-inset-right, 0px), var(--system-inset-right, 0px))',
} as const;
const TAB_FALLBACK = (
  <div className="flex flex-1 items-center justify-center text-xs text-muted-foreground">加载中…</div>
);

function App() {
  const [lyricChoice, setLyricChoice] = useState<{ key: string; id: number | null }>({ key: '', id: null });
  const [tab, setTab] = useState('danmaku');
  const { snapshot, cfg, overlay, setOverlay, error, setError, fail, change } = usePlayerState();
  const [full, setFull] = useState(false);
  const [selectedSongs, setSelectedSongs] = useState<Song[]>(EMPTY_SONGS);
  const [autoSearch, setAutoSearch] = useState<SearchRequest | null>(null);
  const autoSearchNonce = useRef(0);

  const np = snapshot?.nowPlaying;
  const currentKey = np ? trackKey(np) : '';
  const merged = (snapshot?.songs?.length || 0) > 1;
  const lyricSongs = useMemo(
    () => (snapshot?.songs?.length ? snapshot.songs : snapshot?.song ? [snapshot.song] : EMPTY_SONGS),
    [snapshot?.songs, snapshot?.song],
  );
  const lyricKey = useMemo(
    () =>
      `${currentKey}:${lyricSongs
        .map((song) => song.songId)
        .sort((a, b) => a - b)
        .join(',')}`,
    [currentKey, lyricSongs],
  );
  const lyricSong =
    lyricSongs.find((song) => song.songId === (lyricChoice.key === lyricKey ? lyricChoice.id : null)) ??
    lyricSongs.find((song) => song.songId === snapshot?.song?.songId) ??
    lyricSongs[0];
  const totalComments = useMemo(
    () => snapshot?.comments.reduce((sum, comment) => sum + (comment.occurrences || 1), 0) || 0,
    [snapshot?.comments],
  );
  const visibleComments = Math.min(snapshot?.comments.length || 0, cfg.commentLimit ?? Infinity);
  const loadingMore = Boolean(snapshot?.loading && snapshot.comments.length > 0);

  const selectionKey = useRef<string | null>(null);
  useEffect(() => {
    selectionKey.current = null;
    setSelectedSongs(EMPTY_SONGS);
  }, [currentKey]);
  useEffect(() => {
    if (currentKey && snapshot?.song && selectionKey.current !== currentKey) {
      setSelectedSongs(snapshot.songs?.length ? snapshot.songs : [snapshot.song]);
      selectionKey.current = currentKey;
    }
  }, [currentKey, snapshot?.song, snapshot?.songs]);

  const selectSongs = useCallback((songs: Song[], selected: boolean) => {
    setSelectedSongs((previous) => {
      const next = new Map(previous.map((song) => [song.songId, song]));
      for (const song of songs) {
        if (selected) next.set(song.songId, song);
        else next.delete(song.songId);
      }
      return [...next.values()];
    });
  }, []);
  const clearSelection = useCallback(() => setSelectedSongs(EMPTY_SONGS), []);
  const clearError = useCallback(() => setError(''), [setError]);
  const toggleFull = useCallback(() => startTransition(() => setFull((value) => !value)), []);
  const returnToDanmaku = useCallback(() => startTransition(() => setTab('danmaku')), []);
  const selectLyric = useCallback((id: number) => setLyricChoice({ key: lyricKey, id }), [lyricKey]);

  const openManualMatch = useCallback(() => {
    const keyword = np ? `${np.title} ${np.artist}`.trim() : '';
    setSelectedSongs(snapshot?.songs || (snapshot?.song ? [snapshot.song] : EMPTY_SONGS));
    setAutoSearch({ keyword, nonce: ++autoSearchNonce.current });
    startTransition(() => setTab('search'));
  }, [np, snapshot?.song, snapshot?.songs]);

  useEffect(() => {
    if (!full || tab !== 'danmaku' || !cfg.keepScreenOnFullscreen) return;
    void invoke('plugin:media|set_keep_screen_on', { enabled: true }).catch(fail);
    return () => {
      void invoke('plugin:media|set_keep_screen_on', { enabled: false }).catch(fail);
    };
  }, [full, tab, cfg.keepScreenOnFullscreen, fail]);

  useEffect(() => {
    const back = (e: KeyboardEvent) => {
      if (e.key === 'Escape') startTransition(() => setFull(false));
    };
    window.addEventListener('keydown', back);
    return () => window.removeEventListener('keydown', back);
  }, []);

  useEffect(() => {
    if (full || tab !== 'danmaku') {
      const back = () => {
        if (full) startTransition(() => setFull(false));
        else startTransition(() => setTab('danmaku'));
      };
      if (window.history.state?.musicdanBack) window.history.replaceState({ musicdanBack: true }, '');
      else window.history.pushState({ musicdanBack: true }, '');
      window.addEventListener('popstate', back);
      return () => window.removeEventListener('popstate', back);
    }
    if (window.history.state?.musicdanBack) window.history.back();
    return undefined;
  }, [tab, full]);

  const waiting = !snapshot?.permissionGranted
    ? '需要授权读取播放信息'
    : !np
      ? '在音乐 App 播放一首歌'
      : snapshot.comments.length
        ? ''
        : snapshot.loading
          ? '正在加载热评…'
          : snapshot.error
            ? '暂时没有匹配成功'
            : '这首歌还没有可用评论';

  return (
    <div
      className="fixed inset-0 flex flex-col overflow-hidden bg-background text-foreground metal-sheen"
      style={SAFE_AREA_STYLE}
    >
      {error && (
        <Alert variant="destructive" className="shrink-0">
          <div className="flex items-center justify-between gap-3">
            <AlertDescription>{error}</AlertDescription>
            <Button variant="outline" size="sm" aria-label="关闭提示" onClick={clearError}>
              关闭
            </Button>
          </div>
        </Alert>
      )}

      <Tabs
        value={tab}
        onValueChange={(value) => {
          startTransition(() => setTab(String(value)));
          void invoke('plugin:media|haptic_feedback', { kind: 'tick' }).catch(() => {});
        }}
        className="flex min-h-0 flex-1 flex-col"
      >
        <main
          className={cn(
            'mx-auto flex min-h-0 w-full flex-1 flex-col overflow-hidden',
            full ? 'p-0' : 'max-w-[850px] gap-3 px-4 pt-4 pb-3 sm:px-6',
          )}
        >
          {tab === 'danmaku' && (
            <ViewTransition enter="fade-in" exit="fade-out" default="none">
              <section aria-label="弹幕播放器" className="flex min-h-0 flex-1 flex-col gap-3">
                {(np || !full) && (
                  <ViewTransition enter="fade-in" exit="fade-out" default="none">
                    <header className={cn('flex shrink-0 items-center gap-3', full && 'px-4 pt-3')}>
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <MarqueeText text={np ? np.title : 'MusicDan'} kind="title" />
                        <MarqueeText
                          text={
                            np
                              ? [np.artist, np.album || snapshot?.song?.album].filter(Boolean).join(' · ') || '未知专辑'
                              : '等待识别当前播放歌曲'
                          }
                          kind="caption"
                        />
                      </div>
                      {!full && (
                        <Badge
                          variant={merged || snapshot?.song ? 'default' : 'secondary'}
                          className="max-w-[52%] shrink-0"
                        >
                          <span className="truncate">
                            {merged && snapshot?.songs
                              ? `已合并 ${snapshot.songs.length} 首歌曲的评论`
                              : snapshot?.manualMatch
                                ? `已保存的匹配${snapshot.song && np && snapshot.song.name !== np.title ? ` · ${snapshot.song.name}` : ''}`
                                : snapshot?.song
                                  ? `自动匹配${np && snapshot.song.name !== np.title ? ` · ${snapshot.song.name}` : ''}`
                                  : '等待识别当前歌曲'}
                          </span>
                        </Badge>
                      )}
                    </header>
                  </ViewTransition>
                )}

                <ViewTransition name="lyric-stage" update="auto" default="none">
                  <div
                    className={cn(
                      'relative flex min-h-[160px] flex-1 flex-col overflow-hidden bg-card metal-sheen-soft',
                      !full && 'rounded-2xl',
                    )}
                  >
                    <LyricsBackground
                      key={`${currentKey}:${lyricSong?.songId}`}
                      snapshot={snapshot}
                      songId={lyricSong?.songId}
                      onError={fail}
                    />
                    <div className="pointer-events-none absolute inset-0 z-10">
                      <Danmaku snapshot={snapshot} settings={cfg} />
                    </div>
                    {waiting && (
                      <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 p-5 text-center">
                        <p className="m-0 text-sm text-muted-foreground">{waiting}</p>
                        {!snapshot?.permissionGranted ? (
                          <Button onClick={() => void invoke('plugin:media|open_permission_settings').catch(fail)}>
                            授权读取播放信息
                          </Button>
                        ) : snapshot?.error ? (
                          <Button variant="secondary" onClick={() => void invoke('retry_match').catch(fail)}>
                            重新匹配
                          </Button>
                        ) : null}
                      </div>
                    )}
                  </div>
                </ViewTransition>

                <ViewTransition>
                  <div
                    className={cn(
                      'flex shrink-0 flex-col',
                      full && 'bg-gradient-to-t from-background/95 to-transparent px-4 pb-3 pt-6',
                    )}
                  >
                    <PlaybackControls
                      key={`${currentKey}:${np?.packageName || ''}`}
                      snapshot={snapshot}
                      full={full}
                      totalComments={totalComments}
                      visibleComments={visibleComments}
                      loadingMore={loadingMore}
                      lyricSongs={lyricSongs}
                      lyricKey={lyricKey}
                      lyricSongId={lyricSong?.songId}
                      onError={fail}
                      onToggleFull={toggleFull}
                      onOpenManualMatch={openManualMatch}
                      onSelectLyric={selectLyric}
                    />
                  </div>
                </ViewTransition>
              </section>
            </ViewTransition>
          )}

          {tab === 'search' && (
            <ViewTransition enter="fade-in" exit="fade-out" default="none">
              <Suspense fallback={TAB_FALLBACK}>
                <ViewTransition enter="fade-in" default="none">
                  <SearchView
                    playingDuration={np?.duration || 0}
                    canMatch={Boolean(np)}
                    currentKey={currentKey}
                    selectedSongs={selectedSongs}
                    onSelectSongs={selectSongs}
                    onClearSelection={clearSelection}
                    onApplied={returnToDanmaku}
                    onClearError={clearError}
                    onError={fail}
                    autoSearch={autoSearch}
                  />
                </ViewTransition>
              </Suspense>
            </ViewTransition>
          )}

          {tab === 'settings' && (
            <ViewTransition enter="fade-in" exit="fade-out" default="none">
              <Suspense fallback={TAB_FALLBACK}>
                <ViewTransition enter="fade-in" default="none">
                  <SettingsView
                    permissionGranted={Boolean(snapshot?.permissionGranted)}
                    cfg={cfg}
                    overlay={overlay}
                    onSetOverlay={setOverlay}
                    onChange={change}
                    onClearError={clearError}
                    onError={fail}
                  />
                </ViewTransition>
              </Suspense>
            </ViewTransition>
          )}
        </main>

        {!full && (
          <ViewTransition enter="fade-in" exit="fade-out" default="none">
            <nav aria-label="主导航" className="w-full shrink-0 border-t bg-background px-3 pt-2 pb-2">
              <div className="mx-auto w-full max-w-[850px]">
                <TabsList className="grid h-16 w-full grid-cols-3 rounded-2xl">
                  <TabsTrigger value="danmaku" className="flex-col gap-1 text-xs data-active:shadow-none">
                    <MessagesSquare className="size-5" />
                    弹幕
                  </TabsTrigger>
                  <TabsTrigger
                    value="search"
                    className="flex-col gap-1 text-xs data-active:shadow-none"
                    onPointerEnter={() => void loadSearchView()}
                    onFocus={() => void loadSearchView()}
                  >
                    <Search className="size-5" />
                    搜索匹配
                  </TabsTrigger>
                  <TabsTrigger
                    value="settings"
                    className="flex-col gap-1 text-xs data-active:shadow-none"
                    onPointerEnter={() => void loadSettingsView()}
                    onFocus={() => void loadSettingsView()}
                  >
                    <SettingsIcon className="size-5" />
                    设置
                  </TabsTrigger>
                </TabsList>
              </div>
            </nav>
          </ViewTransition>
        )}
      </Tabs>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
