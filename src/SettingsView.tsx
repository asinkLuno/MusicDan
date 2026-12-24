import { memo, useCallback, useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { compareVersions, parseReleaseNotes } from './release';
import type { ReleaseInfo, UpdateStatus } from './release';
import type { Settings } from './types';
import type { OverlayStatus } from './usePlayerState';
import { invoke, listen } from './commands';
import type { DownloadProgress } from './commands';

// GitHub Pages 是应用发布与下载的统一入口
const DOWNLOAD_PAGE = 'https://asinkluno.github.io/MusicDan/';
// 设置页多次进出时复用检查结果，避免重复请求
let updateCache: UpdateStatus | null = null;

const REFRESH_STOPS = [5, 10, 20, 35, 50, 100];

const PERCENT_FORMAT = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 0 });

function SettingRow({
  label,
  description,
  className,
  children,
}: {
  label: string;
  description?: string;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={cn('flex min-h-14 items-center justify-between gap-4 px-5 py-3', className)}>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-sm font-medium text-foreground">{label}</span>
        {description && <span className="text-xs text-muted-foreground">{description}</span>}
      </div>
      {children}
    </div>
  );
}

function SliderRow({
  label,
  value,
  display,
  children,
}: {
  label: string;
  value: number;
  display: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2.5 px-5 py-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium text-foreground">{label}</span>
        <span className="font-mono text-xs font-semibold text-primary tabular-nums">{display}</span>
      </div>
      {children}
      <input type="hidden" value={value} readOnly aria-hidden="true" />
    </div>
  );
}

export default memo(function SettingsView({
  permissionGranted,
  cfg,
  overlay,
  onSetOverlay,
  onChange,
  onClearError,
  onError,
}: {
  permissionGranted: boolean;
  cfg: Settings;
  overlay: OverlayStatus;
  onSetOverlay: (next: OverlayStatus) => void;
  onChange: (patch: Partial<Settings>) => void;
  onClearError: () => void;
  onError: (error: unknown) => void;
}) {
  const [commentLimitDraft, setCommentLimitDraft] = useState(() =>
    cfg.commentLimit == null ? '' : String(cfg.commentLimit),
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setCommentLimitDraft(cfg.commentLimit == null ? '' : String(cfg.commentLimit));
  }, [cfg.commentLimit]);

  async function toggleOverlay() {
    setBusy(true);
    onClearError();
    try {
      if (!overlay.granted) {
        await invoke('plugin:media|open_overlay_settings');
      } else {
        await invoke('plugin:media|set_overlay', { enabled: !overlay.running });
        onSetOverlay({ ...overlay, running: !overlay.running });
      }
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  }

  const refreshStops = REFRESH_STOPS.includes(cfg.commentRefreshPercent)
    ? REFRESH_STOPS
    : [...REFRESH_STOPS, cfg.commentRefreshPercent].sort((a, b) => a - b);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto pb-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <div className="flex flex-col gap-4">
        <div className="flex shrink-0 flex-col gap-1 px-1">
          <h1 className="m-0 text-xl font-bold">设置</h1>
          <p className="m-0 text-xs text-muted-foreground">调整弹幕显示、播放行为与跨应用悬浮</p>
        </div>

        <Card className="gap-0 overflow-hidden py-0">
          <CardHeader className="px-5 pt-4 pb-2">
            <CardTitle>权限</CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-border p-0">
            <SettingRow
              label="播放信息"
              description={permissionGranted ? '已授权读取当前播放' : '点击开关前往系统授权'}
            >
              <Switch
                aria-label="授权读取播放信息"
                checked={permissionGranted}
                onCheckedChange={() => void invoke('plugin:media|open_permission_settings').catch(onError)}
              />
            </SettingRow>
            <SettingRow label="悬浮弹幕" description={overlay.granted ? '在其他应用上层显示弹幕' : '需要悬浮窗权限'}>
              <Switch
                aria-label="开启悬浮弹幕"
                checked={overlay.running}
                disabled={busy || !overlay.supported}
                onCheckedChange={() => void toggleOverlay()}
              />
            </SettingRow>
          </CardContent>
        </Card>

        <Card className="gap-0 overflow-hidden py-0">
          <CardHeader className="px-5 pt-4 pb-2">
            <CardTitle>弹幕显示</CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-border p-0">
            <SliderRow label="字号" value={cfg.fontSize} display={`${cfg.fontSize} px`}>
              <Slider
                value={[cfg.fontSize]}
                min={12}
                max={32}
                step={1}
                aria-label="弹幕字号"
                className="touch-none"
                onValueChange={(values) => onChange({ fontSize: values[0] ?? cfg.fontSize })}
              />
            </SliderRow>
            <SliderRow label="不透明度" value={cfg.opacity} display={PERCENT_FORMAT.format(cfg.opacity)}>
              <Slider
                value={[cfg.opacity]}
                min={0.2}
                max={0.8}
                step={0.01}
                aria-label="弹幕不透明度"
                className="touch-none"
                onValueChange={(values) => onChange({ opacity: Number((values[0] ?? cfg.opacity).toFixed(2)) })}
              />
            </SliderRow>
            <div className="flex flex-col gap-2.5 px-5 py-4">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="comment-limit" className="text-sm font-medium text-foreground">
                  弹幕显示上限
                </Label>
                <span className="font-mono text-xs font-semibold text-primary tabular-nums">
                  {cfg.commentLimit == null ? '不限' : cfg.commentLimit}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Input
                  id="comment-limit"
                  type="text"
                  inputMode="numeric"
                  className="h-11 flex-1"
                  placeholder="留空表示不限"
                  value={commentLimitDraft}
                  onChange={(e) => setCommentLimitDraft(e.target.value)}
                />
                <Button
                  className="h-11"
                  onClick={() => {
                    const value = commentLimitDraft.trim();
                    if (!value) {
                      onChange({ commentLimit: null });
                      return;
                    }
                    const limit = Number(value);
                    if (!/^\d+$/.test(value) || !Number.isSafeInteger(limit) || limit < 1 || limit > 4294967295) {
                      onError('请输入有效的正整数，或留空表示不限');
                      return;
                    }
                    onChange({ commentLimit: limit });
                  }}
                >
                  保存
                </Button>
              </div>
              <p className="m-0 text-xs text-muted-foreground">
                后台始终全量抓取；设置上限后优先显示高赞弹幕，合并后的一组算一条，修改无需重新抓取。
              </p>
            </div>
          </CardContent>
        </Card>

        <Card className="gap-0 overflow-hidden py-0">
          <CardHeader className="px-5 pt-4 pb-2">
            <CardTitle>播放行为</CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-border p-0">
            <SettingRow label="全屏保持常亮" description="全屏弹幕播放时阻止屏幕自动熄灭">
              <Switch
                aria-label="全屏保持常亮"
                checked={cfg.keepScreenOnFullscreen}
                onCheckedChange={(checked) => onChange({ keepScreenOnFullscreen: checked === true })}
              />
            </SettingRow>
            <SettingRow label="长评驻留" description="长评在顶部或底部居中停留数秒后淡出，不遮挡当前歌词">
              <Switch
                aria-label="长评驻留顶部"
                checked={cfg.pinLongComments}
                onCheckedChange={(checked) => onChange({ pinLongComments: checked === true })}
              />
            </SettingRow>
          </CardContent>
        </Card>

        <Card className="gap-0 overflow-hidden py-0">
          <CardHeader className="px-5 pt-4 pb-2">
            <CardTitle>评论更新</CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-border p-0">
            <div className="flex flex-col gap-1 px-5 py-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium text-foreground">评论增长后重新抓取</span>
                <Select
                  value={String(cfg.commentRefreshPercent)}
                  onValueChange={(value) => onChange({ commentRefreshPercent: Number(value) })}
                >
                  <SelectTrigger aria-label="评论增长后重新抓取阈值" className="h-11 w-28">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {refreshStops.map((stop) => (
                      <SelectItem key={stop} value={String(stop)} className="h-11">
                        {`${stop}%`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <p className="m-0 text-xs text-muted-foreground">
                仅在打开或切换歌曲时检查总评论数，未达到阈值时继续使用本地缓存。
              </p>
            </div>
          </CardContent>
        </Card>

        <VersionSection />
      </div>
    </div>
  );
});

function ReleaseNotes({ label, release }: { label: string; release?: ReleaseInfo | null }) {
  const blocks = release?.notes ? parseReleaseNotes(release.notes) : [];
  if (!blocks.length) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <p className="m-0 text-sm font-bold text-foreground">{label}</p>
      {blocks.map((block, index) =>
        block.kind === 'heading' ? (
          <p key={index} className={cn('m-0 text-xs font-semibold text-foreground/90', index > 0 && 'pt-1')}>
            {block.text}
          </p>
        ) : block.kind === 'item' ? (
          <div key={index} className="flex items-start gap-2 text-xs text-muted-foreground">
            <span>·</span>
            <p className="m-0 flex-1">{block.text}</p>
          </div>
        ) : (
          <p key={index} className="m-0 text-xs text-muted-foreground">
            {block.text}
          </p>
        ),
      )}
    </div>
  );
}

function VersionSection() {
  const [status, setStatus] = useState<UpdateStatus | null>(updateCache);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>(updateCache ? 'ready' : 'loading');
  const [checkError, setCheckError] = useState('');
  const [updateError, setUpdateError] = useState('');
  const [busy, setBusy] = useState<'download' | 'install' | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [installerOpened, setInstallerOpened] = useState(false);
  const [needsPermission, setNeedsPermission] = useState(false);

  const check = useCallback(async () => {
    setPhase('loading');
    setCheckError('');
    setUpdateError('');
    try {
      const next = await invoke('check_update');
      updateCache = next;
      setStatus(next);
      setPhase('ready');
    } catch (e) {
      setCheckError(e instanceof Error ? e.message : String(e));
      setPhase('error');
    }
  }, []);
  useEffect(() => {
    if (!updateCache) void check();
  }, [check]);
  useEffect(() => {
    let stop: (() => void) | null = null;
    let cancelled = false;
    void listen<DownloadProgress>('update://progress', (payload) => {
      setProgress(payload.total > 0 ? Math.min(1, payload.received / payload.total) : null);
    }).then((unlisten) => {
      if (cancelled) unlisten();
      else stop = unlisten;
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  const latest = status?.latest ?? null;
  const hasUpdate = !!status && !!latest && compareVersions(status.currentVersion, latest.version) < 0;

  const openUrl = async (url: string) => {
    setUpdateError('');
    try {
      await invoke('plugin:media|open_url', { url });
    } catch (e) {
      setUpdateError(e instanceof Error ? e.message : String(e));
    }
  };
  const openInstallPermission = async () => {
    setUpdateError('');
    try {
      await invoke('plugin:media|open_install_permission_settings');
    } catch (e) {
      setUpdateError(e instanceof Error ? e.message : String(e));
    }
  };
  const installUpdate = async () => {
    if (!latest?.apkUrl) return;
    if (!latest.sha256) {
      setUpdateError('该版本未提供 SHA-256 校验值，请到发布页手动下载');
      return;
    }
    setUpdateError('');
    setInstallerOpened(false);
    try {
      const permission = await invoke('plugin:media|install_permission');
      if (!permission.supported) {
        setUpdateError('当前平台不支持应用内安装');
        return;
      }
      if (!permission.granted) {
        setNeedsPermission(true);
        await openInstallPermission();
        setUpdateError('请在系统设置中允许 MusicDan 安装应用，然后返回重试');
        return;
      }
      setNeedsPermission(false);
      setBusy('download');
      setProgress(0);
      const file = await invoke('download_update', { url: latest.apkUrl, sha256: latest.sha256 });
      setBusy('install');
      await invoke('plugin:media|install_apk', { path: file.path });
      setInstallerOpened(true);
    } catch (e) {
      setUpdateError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
      setProgress(null);
    }
  };

  const percent = progress === null ? null : Math.round(progress * 100);
  return (
    <Card>
      <CardHeader>
        <CardTitle>版本与更新</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <span className="flex-1 text-sm font-medium text-foreground">当前版本</span>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {status ? `v${status.currentVersion}` : '…'}
          </span>
          <Button variant="outline" size="sm" disabled={phase === 'loading'} onClick={() => void check()}>
            {phase === 'loading' ? '检查中…' : '检查更新'}
          </Button>
        </div>
        {phase === 'error' && (
          <div className="flex flex-col gap-2">
            <p className="m-0 text-xs text-muted-foreground">检查更新失败：{checkError}</p>
            <Button variant="outline" size="sm" className="self-start" onClick={() => void openUrl(DOWNLOAD_PAGE)}>
              打开下载页
            </Button>
          </div>
        )}
        {phase === 'ready' && hasUpdate && latest && (
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-3">
              <span className="flex-1 text-sm font-semibold text-foreground">发现新版本 v{latest.version}</span>
              <Button size="sm" disabled={!!busy} onClick={() => void installUpdate()}>
                {busy === 'download'
                  ? '下载中…'
                  : busy === 'install'
                    ? '安装中…'
                    : installerOpened
                      ? '再次安装'
                      : '下载并安装'}
              </Button>
            </div>
            {busy === 'download' && (
              <div className="flex flex-col gap-1.5">
                <Progress
                  value={(progress ?? 0) * 100}
                  aria-label={percent === null ? '正在下载并校验安装包' : `正在下载并校验安装包 ${percent}%`}
                />
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  {percent === null ? '正在下载并校验安装包…' : `正在下载并校验安装包 ${percent}%`}
                </span>
              </div>
            )}
            {installerOpened && (
              <p className="m-0 text-xs text-muted-foreground">安装包已通过 SHA-256 校验，请在系统安装器中确认安装。</p>
            )}
            {needsPermission && (
              <Button variant="outline" size="sm" className="self-start" onClick={() => void openInstallPermission()}>
                打开安装授权设置
              </Button>
            )}
            {updateError && <p className="m-0 text-xs text-muted-foreground">{updateError}</p>}
          </div>
        )}
        {phase === 'ready' && latest && !hasUpdate && <p className="m-0 text-xs text-muted-foreground">已是最新版本</p>}
        {phase === 'ready' && !latest && <p className="m-0 text-xs text-muted-foreground">暂时无法获取更新信息</p>}
        {updateError && phase !== 'ready' && (
          <p className="m-0 text-xs text-muted-foreground">操作失败：{updateError}</p>
        )}
        <Separator />
        {status?.currentRelease ? (
          <ReleaseNotes label={`v${status.currentVersion} 更新内容`} release={status.currentRelease} />
        ) : (
          <p className="m-0 text-xs text-muted-foreground">暂无本版本的更新说明</p>
        )}
        {phase === 'ready' && hasUpdate && latest && (
          <ReleaseNotes label={`v${latest.version} 更新内容`} release={latest} />
        )}
      </CardContent>
    </Card>
  );
}
