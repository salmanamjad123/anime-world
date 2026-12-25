/**
 * Video Player Component
 * HLS video player with custom controls
 */

'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import { Play, Pause, Volume2, VolumeX, Maximize, Settings, Check, RotateCcw, RotateCw, SkipForward } from 'lucide-react';
import { HlsSafeLoader } from '@/lib/hls-safe-loader';
import {
  initialHlsViaProxy,
  shouldPreferDirectHls,
  wrapHlsUrl,
  wrapSubtitleUrl,
} from '@/lib/hls-proxy';

import { usePlayerStore } from '@/store/usePlayerStore';
import { useIsMobile } from '@/hooks/useMediaQuery';
import { cn } from '@/lib/utils';
import { VideoSource, Subtitle } from '@/types/stream';
import {
  pickDefaultSubtitle,
  withoutForcedSubtitles,
  type AudioCategory,
} from '@/lib/subtitles/tracks';

type HlsTransport = 'direct' | 'proxy';

function audioTrackText(track: { name?: string; lang?: string; label?: string; language?: string }): string {
  return `${track.name || ''} ${track.label || ''} ${track.lang || ''} ${track.language || ''}`.toLowerCase();
}

function isEnglishAudioTrack(track: { name?: string; lang?: string; label?: string; language?: string }): boolean {
  const text = audioTrackText(track);
  return text.includes('english') || track.lang === 'en' || track.language === 'en';
}

function isJapaneseAudioTrack(track: { name?: string; lang?: string; label?: string; language?: string }): boolean {
  const text = audioTrackText(track);
  return text.includes('japanese') || track.lang === 'ja' || track.language === 'ja' || text.includes('jpn');
}

/** Same HLS file often carries Japanese + English audio. Default is Japanese. */
function selectHlsAudioTrack(hls: Hls, category: AudioCategory) {
  const tracks = hls.audioTracks || [];
  if (tracks.length < 2) return;
  const index = tracks.findIndex((track) =>
    category === 'dub' ? isEnglishAudioTrack(track) : isJapaneseAudioTrack(track)
  );
  if (index >= 0 && hls.audioTrack !== index) {
    hls.audioTrack = index;
  }
}

function selectNativeAudioTrack(video: HTMLVideoElement, category: AudioCategory) {
  const tracks = (
    video as HTMLVideoElement & {
      audioTracks?: { length: number; [index: number]: { enabled: boolean; label?: string; language?: string } };
    }
  ).audioTracks;
  if (!tracks || tracks.length < 2) return;
  let matched = false;
  for (let i = 0; i < tracks.length; i++) {
    const track = tracks[i];
    const useTrack =
      category === 'dub' ? isEnglishAudioTrack(track) : isJapaneseAudioTrack(track);
    track.enabled = useTrack;
    if (useTrack) matched = true;
  }
  if (!matched) {
    tracks[0].enabled = true;
  }
}

interface VideoPlayerProps {
  src: string;
  sources?: VideoSource[]; // All quality sources
  subtitles?: Subtitle[]; // Subtitle tracks
  poster?: string;
  /** Embed URL (megacloud, etc.) - uses iframe, works without proxy like AniWatch */
  embedUrl?: string;
  /** Referer for subtitle CDN proxy (Megaplay / Anivexa) */
  streamReferer?: string | null;
  /** Sub vs dub — used to pick English vs English Dubtitle. */
  audioCategory?: AudioCategory;
  onTimeUpdate?: (currentTime: number, duration: number) => void;
  onEnded?: () => void;
  autoPlay?: boolean;
  /** Start time of intro/OP in seconds. Default 0 if not provided. */
  introStartSeconds?: number;
  /** End time of intro/OP in seconds. Only show "Skip Intro" when provided. */
  introEndSeconds?: number;
  /** Length of outro/ED in seconds. Only show "Skip Outro" when provided. */
  outroLengthSeconds?: number;
  /** Start playback at this position in seconds (for Continue Watching). */
  initialTime?: number;
  /** Called after repeated HLS/network failures (stale CDN link — trigger stream refresh). */
  onPlaybackError?: () => void;
}

export function VideoPlayer({
  src,
  sources = [],
  subtitles = [],
  poster,
  embedUrl,
  streamReferer,
  audioCategory = 'sub',
  onTimeUpdate,
  onEnded,
  autoPlay = false,
  introStartSeconds,
  introEndSeconds,
  outroLengthSeconds,
  initialTime,
  onPlaybackError,
}: VideoPlayerProps) {
  const playbackSubtitles = useMemo(
    () => withoutForcedSubtitles(subtitles),
    [subtitles]
  );
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const hlsFatalRetriesRef = useRef(0);
  const hlsTransportRef = useRef<HlsTransport>('direct');
  const triedProxyRef = useRef(false);
  const triedDirectRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const settingsMenuRef = useRef<HTMLDivElement>(null);
  const hideControlsTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const prevSubtitlesKeyRef = useRef<string | null>(null);
  const isPlayingRef = useRef(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [showQualityMenu, setShowQualityMenu] = useState(false);
  const [showSubtitleMenu, setShowSubtitleMenu] = useState(false);
  const [currentQuality, setCurrentQuality] = useState<string>('auto');
  const [currentSubtitle, setCurrentSubtitle] = useState<string>('off');
  const [autoQuality, setAutoQuality] = useState(true);
  /** Native HLS failed (e.g. CDN blocks proxy) — use Megaplay iframe */
  const [forceEmbed, setForceEmbed] = useState(false);
  
  const { volume, playbackSpeed, setVolume, subtitlePosition, setSubtitlePosition } = usePlayerStore();
  const isMobile = useIsMobile();

  // Keep ref in sync for timeout callback
  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  // Close settings menu when clicking outside
  useEffect(() => {
    if (!showSettings) return;
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (settingsMenuRef.current && !settingsMenuRef.current.contains(target)) {
        setShowSettings(false);
        setShowQualityMenu(false);
        setShowSubtitleMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [showSettings]);

  // Get current source based on selected quality
  const getCurrentSource = () => {
    if (!sources || sources.length === 0) return src;
    
    if (autoQuality || currentQuality === 'auto') {
      // Return highest quality for auto mode
      const sortedSources = [...sources].sort((a, b) => {
        const qualityOrder: Record<string, number> = { '1080p': 4, '720p': 3, '480p': 2, '360p': 1, 'default': 0 };
        return (qualityOrder[b.quality] || 0) - (qualityOrder[a.quality] || 0);
      });
      return sortedSources[0]?.url || src;
    }
    
    const selectedSource = sources.find(s => s.quality === currentQuality);
    return selectedSource?.url || src;
  };

  // Handle quality change
  const handleQualityChange = (quality: string) => {
    const video = videoRef.current;
    if (!video) return;
    
    const currentPlaybackTime = video.currentTime;
    const wasPlaying = !video.paused;
    
    if (quality === 'auto') {
      setAutoQuality(true);
      setCurrentQuality('auto');
    } else {
      setAutoQuality(false);
      setCurrentQuality(quality);
    }
    
    setShowQualityMenu(false);
    setShowSettings(false);
    
    // HLS will reload with new source
    // We'll restore playback position in the MANIFEST_PARSED event
    if (hlsRef.current && wasPlaying) {
      setTimeout(() => {
        video.currentTime = currentPlaybackTime;
        video.play().catch(console.error);
      }, 100);
    }
  };

  // Handle subtitle change
  const handleSubtitleChange = (subtitleLang: string) => {
    const video = videoRef.current;
    if (!video) return;
    
    setCurrentSubtitle(subtitleLang);
    setShowSubtitleMenu(false);
    setShowSettings(false);

    // Enable/disable text tracks
    const tracks = video.textTracks;
    
    for (let i = 0; i < tracks.length; i++) {
      const track = tracks[i];

      if (subtitleLang === 'off') {
        track.mode = 'disabled';
      } else if (
        track.language === subtitleLang || 
        track.label === subtitleLang ||
        track.language === subtitleLang.toLowerCase() ||
        track.label?.toLowerCase() === subtitleLang.toLowerCase()
      ) {
        track.mode = 'showing';
      } else {
        track.mode = 'disabled';
      }
    }
  };

  // Reset embed fallback when the stream URL changes
  useEffect(() => {
    setForceEmbed(false);
    triedProxyRef.current = false;
    triedDirectRef.current = false;
  }, [src]);

  // Initialize HLS
  useEffect(() => {
    const video = videoRef.current;
    const currentSrc = getCurrentSource();
    if (!video || !currentSrc || forceEmbed) return;

    setIsLoading(true);
    hlsFatalRetriesRef.current = 0;

    const startViaProxy = initialHlsViaProxy(currentSrc);
    const proxyEnabled = startViaProxy || process.env.NEXT_PUBLIC_USE_PROXY === 'true';
    hlsTransportRef.current = startViaProxy ? 'proxy' : 'direct';
    if (startViaProxy) triedProxyRef.current = true;
    else triedDirectRef.current = true;

    const failOrFallback = () => {
      setIsLoading(false);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (embedUrl) {
        setForceEmbed(true);
        return;
      }
      onPlaybackError?.();
    };

    const switchTransport = (next: HlsTransport) => {
      hlsTransportRef.current = next;
      if (next === 'proxy') triedProxyRef.current = true;
      else triedDirectRef.current = true;
      hlsFatalRetriesRef.current = 0;
      const hls = hlsRef.current;
      if (!hls) return false;
      hls.loadSource(
        wrapHlsUrl(currentSrc, next === 'proxy', streamReferer || undefined)
      );
      return true;
    };

    // Check if HLS is supported
    if (currentSrc.includes('.m3u8')) {
      if (Hls.isSupported()) {
        const hls = new Hls({
          loader: HlsSafeLoader,
          enableWorker: true,
          lowLatencyMode: true,
          backBufferLength: 90,
          startLevel: autoQuality ? -1 : undefined,
          capLevelToPlayerSize: true,
          maxMaxBufferLength: 30,
          audioPreference:
            audioCategory === 'dub'
              ? { lang: 'en', name: 'English' }
              : { lang: 'ja', name: 'Japanese' },
        });

        hlsRef.current = hls;

        const finalSrc = wrapHlsUrl(
          currentSrc,
          hlsTransportRef.current === 'proxy',
          streamReferer || undefined
        );
        hls.loadSource(finalSrc);
        hls.attachMedia(video);

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          selectHlsAudioTrack(hls, audioCategory);
          if (!(initialTime && initialTime > 0)) {
            setIsLoading(false);
            if (autoPlay) video.play().catch(console.error);
          }
        });

        hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => {
          selectHlsAudioTrack(hls, audioCategory);
        });

        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal) return;

          // Stay on Worker HLS: try the other transport before Megaplay embed
          if (
            data.type === Hls.ErrorTypes.NETWORK_ERROR &&
            proxyEnabled
          ) {
            const current = hlsTransportRef.current;
            if (current === 'direct' && !triedProxyRef.current) {
              if (switchTransport('proxy')) return;
            }
            if (
              current === 'proxy' &&
              !triedDirectRef.current &&
              shouldPreferDirectHls(currentSrc)
            ) {
              if (switchTransport('direct')) return;
            }
          }

          switch (data.type) {
            case Hls.ErrorTypes.NETWORK_ERROR:
              hlsFatalRetriesRef.current += 1;
              if (hlsFatalRetriesRef.current >= 2) {
                failOrFallback();
              } else {
                hls.startLoad();
              }
              break;
            case Hls.ErrorTypes.MEDIA_ERROR:
              hlsFatalRetriesRef.current += 1;
              if (hlsFatalRetriesRef.current >= 2) {
                failOrFallback();
              } else {
                hls.recoverMediaError();
              }
              break;
            default:
              failOrFallback();
              break;
          }
        });

        return () => {
          hls.destroy();
          hlsRef.current = null;
        };
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        // Native HLS (Safari) — same Worker proxy as hls.js (CDN Referer)
        video.src = wrapHlsUrl(
          currentSrc,
          startViaProxy,
          streamReferer || undefined
        );
        video.onerror = () => failOrFallback();
        const applyNativeAudio = () => selectNativeAudioTrack(video, audioCategory);
        video.addEventListener('loadedmetadata', applyNativeAudio);
        if (!(initialTime && initialTime > 0)) {
          setIsLoading(false);
          if (autoPlay) video.play().catch(console.error);
        }
        return () => {
          video.removeEventListener('loadedmetadata', applyNativeAudio);
          video.removeAttribute('src');
          video.load();
        };
      }
    } else {
      // Direct video file
      video.src = currentSrc;
      if (!(initialTime && initialTime > 0)) {
        setIsLoading(false);
        if (autoPlay) video.play().catch(console.error);
      }
    }
  }, [
    src,
    autoPlay,
    currentQuality,
    autoQuality,
    initialTime,
    onPlaybackError,
    embedUrl,
    forceEmbed,
    streamReferer,
    audioCategory,
  ]);

  // Seek to initialTime when video can play (Continue Watching from ?t=)
  // Keeps loading until seek completes so progress bar doesn't jump
  useEffect(() => {
    const video = videoRef.current;
    if (!video || initialTime == null || initialTime <= 0) return;

    const seekToInitial = () => {
      if (!video.duration || isNaN(video.duration) || video.duration <= 1) return;
      const seekTime = Math.min(initialTime, Math.max(0, video.duration - 1));
      video.currentTime = seekTime;
      setCurrentTime(seekTime);
      setDuration(video.duration);

      let doneCalled = false;
      const done = () => {
        if (doneCalled) return;
        doneCalled = true;
        setIsLoading(false);
        if (autoPlay) video.play().catch(console.error);
      };

      const onSeeked = () => {
        clearTimeout(fallback);
        video.removeEventListener('seeked', onSeeked);
        done();
      };

      video.addEventListener('seeked', onSeeked, { once: true });
      const fallback = setTimeout(done, 2000);
    };

    const onReady = () => requestAnimationFrame(seekToInitial);

    if (video.readyState >= 3) {
      onReady();
    } else {
      video.addEventListener('canplay', onReady, { once: true });
      return () => video.removeEventListener('canplay', onReady);
    }
  }, [initialTime, autoPlay]);

  // Add subtitle tracks to video element
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    // Remove existing subtitle tracks
    const existingTracks = video.querySelectorAll('track');
    existingTracks.forEach(track => track.remove());

    if (playbackSubtitles && playbackSubtitles.length > 0) {
      const defaultTrack = pickDefaultSubtitle(playbackSubtitles, audioCategory);
      const defaultIndex = defaultTrack
        ? playbackSubtitles.findIndex((s) => s.url === defaultTrack.url)
        : 0;
      const defaultLang = playbackSubtitles[defaultIndex]?.lang;

      // Only set default when subtitles change (e.g. new episode), not when user picks a different lang
      const subtitlesKey = playbackSubtitles.map((s) => s.url).join('|');
      if (subtitlesKey !== prevSubtitlesKeyRef.current) {
        prevSubtitlesKeyRef.current = subtitlesKey;
        setCurrentSubtitle(defaultLang);
      }

      // Megaplay ASS CDNs need megaplay Referer; Anivexa tracks often need provider Referer
      const subReferer =
        (streamReferer && streamReferer.trim()) || 'https://megaplay.buzz/';

      let addedIndex = 0;
      let defaultTrackAddedIndex = -1;
      playbackSubtitles.forEach((subtitle, index) => {
        if (!subtitle.url) return;

        const trackEl = document.createElement('track');
        trackEl.kind = 'subtitles';
        trackEl.label = subtitle.label || subtitle.lang;
        trackEl.srclang = subtitle.lang;

        const subUrl = wrapSubtitleUrl(subtitle.url, subReferer);
        trackEl.src = subUrl;

        const isDefault = index === defaultIndex;
        if (isDefault) {
          trackEl.default = true;
          defaultTrackAddedIndex = addedIndex;
        }

        video.appendChild(trackEl);

        const idx = addedIndex++;
        const enableDefault = () => {
          const textTrack = trackEl.track ?? video.textTracks[idx];
          if (textTrack && isDefault && textTrack.mode !== 'showing') {
            textTrack.mode = 'showing';
          }
        };
        trackEl.addEventListener('load', enableDefault);
        trackEl.addEventListener('error', () => {});
      });

      // Fallback: enable default subtitle when video is ready (some browsers need this)
      let loadeddataHandler: (() => void) | null = null;
      if (defaultTrackAddedIndex >= 0) {
        loadeddataHandler = () => {
          const textTrack = video.textTracks[defaultTrackAddedIndex];
          if (textTrack && textTrack.mode !== 'showing') {
            textTrack.mode = 'showing';
          }
        };
        video.addEventListener('loadeddata', loadeddataHandler, { once: true });
      }

      return () => {
        if (loadeddataHandler) {
          video.removeEventListener('loadeddata', loadeddataHandler);
        }
      };
    }
  }, [playbackSubtitles, streamReferer, audioCategory]);

  // Set volume and playback speed
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = volume;
      videoRef.current.playbackRate = playbackSpeed;
    }
  }, [volume, playbackSpeed]);

  // Handle play/pause
  const togglePlay = () => {
    if (videoRef.current) {
      if (isPlaying) {
        videoRef.current.pause();
      } else {
        videoRef.current.play();
      }
    }
  };

  // Handle mute/unmute
  const toggleMute = () => {
    if (videoRef.current) {
      videoRef.current.muted = !isMuted;
      setIsMuted(!isMuted);
    }
  };

  // Handle fullscreen - on mobile, lock to landscape when entering fullscreen
  const toggleFullscreen = async () => {
    const container = containerRef.current;
    if (!container) return;

    if (!document.fullscreenElement) {
      try {
        await container.requestFullscreen();
        setIsFullscreen(true);
        // On mobile: auto-rotate to landscape for better viewing (Chrome Android, etc.)
        const orientation = screen.orientation as unknown as { lock?: (m: string) => Promise<void> };
        if (isMobile && typeof orientation?.lock === 'function') {
          try {
            await orientation.lock('landscape');
          } catch {
            // Orientation lock may fail (e.g. iOS); ignore
          }
        }
      } catch {
        setIsFullscreen(false);
      }
    } else {
      try {
        const orient = screen.orientation as unknown as { unlock?: () => void };
        if (typeof orient?.unlock === 'function') orient.unlock();
      } catch {
        // Ignore unlock errors
      }
      await document.exitFullscreen();
      setIsFullscreen(false);
    }
  };

  // Sync fullscreen state when user exits via system UI (e.g. Android back)
  useEffect(() => {
    const handleFullscreenChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
        try {
          const orient = screen.orientation as unknown as { unlock?: () => void };
          if (typeof orient?.unlock === 'function') orient.unlock();
        } catch {
          /* ignore */
        }
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  // Handle time update
  const handleTimeUpdate = () => {
    if (videoRef.current) {
      const current = videoRef.current.currentTime;
      const total = videoRef.current.duration;
      setCurrentTime(current);
      setDuration(total);
      onTimeUpdate?.(current, total);
    }
  };

  // Handle seek
  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const time = parseFloat(e.target.value);
    if (videoRef.current) {
      videoRef.current.currentTime = time;
      setCurrentTime(time);
    }
  };

  const SKIP_SECONDS = 10;

  // Skip backward 10 seconds
  const skipBackward = () => {
    if (videoRef.current) {
      const newTime = Math.max(0, videoRef.current.currentTime - SKIP_SECONDS);
      videoRef.current.currentTime = newTime;
      setCurrentTime(newTime);
    }
  };

  // Skip forward 10 seconds
  const skipForward = () => {
    if (videoRef.current) {
      const newTime = Math.min(videoRef.current.duration || 0, videoRef.current.currentTime + SKIP_SECONDS);
      videoRef.current.currentTime = newTime;
      setCurrentTime(newTime);
    }
  };

  // Intro/outro skip - only show when data is available from API
  const introStart = introStartSeconds ?? 0;
  const hasIntro = introEndSeconds != null && introEndSeconds > introStart;
  const hasOutro = outroLengthSeconds != null && outroLengthSeconds > 0;
  const showSkipIntro =
    hasIntro &&
    duration > introEndSeconds &&
    currentTime >= introStart + 5 &&
    currentTime < introEndSeconds;
  const showSkipOutro =
    hasOutro &&
    duration > outroLengthSeconds * 2 &&
    currentTime >= Math.max(0, duration - outroLengthSeconds);

  const skipIntro = () => {
    const end = introEndSeconds;
    if (videoRef.current && end != null) {
      videoRef.current.currentTime = end;
      setCurrentTime(end);
    }
  };

  const skipOutro = () => {
    onEnded?.();
  };

  // Handle volume change
  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newVolume = parseFloat(e.target.value);
    setVolume(newVolume);
  };

  // Format time
  const formatTime = (seconds: number) => {
    if (isNaN(seconds)) return '0:00';
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    
    if (h > 0) {
      return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  // Show controls and reset auto-hide timer (mouse + touch)
  const resetHideTimer = () => {
    setShowControls(true);
    if (hideControlsTimeoutRef.current) clearTimeout(hideControlsTimeoutRef.current);
    hideControlsTimeoutRef.current = setTimeout(() => {
      if (isPlayingRef.current) setShowControls(false);
    }, 3000);
  };

  // Zone-based tap/click: center = play/pause; sides = show/hide controls (same on mobile, desktop, fullscreen)
  const handleContainerTap = (clientX: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left;
    const w = rect.width;
    const leftZone = w * 0.35;
    const rightZone = w * 0.65;

    if (x >= leftZone && x <= rightZone) {
      togglePlay();
      resetHideTimer();
    } else {
      setShowControls((prev) => {
        const next = !prev;
        if (next) resetHideTimer();
        return next;
      });
    }
  };

  // Auto-hide controls: only reset when mouse moves inside the video player (not outside)
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const handleMouseMove = () => resetHideTimer();
    container.addEventListener('mousemove', handleMouseMove);
    return () => {
      container.removeEventListener('mousemove', handleMouseMove);
      if (hideControlsTimeoutRef.current) clearTimeout(hideControlsTimeoutRef.current);
    };
  }, []);

   // Keyboard shortcuts: Space = play/pause, Left = -10s, Right = +10s
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!videoRef.current) return;
      const video = videoRef.current;
      const skip = 10;

      if (e.key === ' ') {
        e.preventDefault();
        // Don't toggle when focus is in an input (e.g. search)
        const tag = document.activeElement?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
        if (video.paused) {
          video.play().catch(console.error);
        } else {
          video.pause();
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        video.currentTime = Math.max(0, video.currentTime - skip);
        setCurrentTime(video.currentTime);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        video.currentTime = Math.min(video.duration || 0, video.currentTime + skip);
        setCurrentTime(video.currentTime);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Embed URL with subtitle param (some embeds accept sub=, subtitle=, vtt=)
  // Use same-origin proxy for subtitles (browser blocks cross-origin e.g. Railway)
  const embedWithSubs = useMemo(() => {
    if (!embedUrl || !playbackSubtitles?.length) return embedUrl ?? '';
    const sub = pickDefaultSubtitle(playbackSubtitles, audioCategory) ?? playbackSubtitles[0];
    if (!sub?.url) return embedUrl;
    const subReferer =
      (streamReferer && streamReferer.trim()) || 'https://megaplay.buzz/';
    const subUrl = wrapSubtitleUrl(sub.url, subReferer);
    const sep = embedUrl.includes('?') ? '&' : '?';
    // Some embeds use sub=, others subtitle= or vtt= - try sub first (most common)
    return `${embedUrl}${sep}sub=${encodeURIComponent(subUrl)}&subtitle=${encodeURIComponent(subUrl)}`;
  }, [embedUrl, playbackSubtitles, streamReferer, audioCategory]);

  // Prefer native HLS when available (avoids Megaplay iframe ads).
  const hasNativeSource =
    Boolean(src?.includes('.m3u8')) ||
    (sources?.some((s) => s?.isM3U8 || s?.url?.includes('.m3u8')) ?? false);

  // Embed: no HLS, or native HLS exhausted (CDN/proxy failures)
  if (embedUrl && (!hasNativeSource || forceEmbed)) {
    return (
      <div className="relative w-full aspect-video bg-black rounded-lg overflow-hidden">
        <iframe
          src={embedWithSubs}
          className="absolute inset-0 w-full h-full border-0"
          allowFullScreen
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          referrerPolicy="strict-origin-when-cross-origin"
          title="Anime player"
          onLoad={() => setIsLoading(false)}
        />
        {isLoading && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/50">
            <div className="animate-spin rounded-full h-16 w-16 border-t-2 border-b-2 border-blue-500" />
          </div>
        )}
      </div>
    );
  }

  return (

    <div
      ref={containerRef}
      className={cn(
        'relative w-full aspect-video bg-black rounded-lg group video-player-main',
        showSettings ? 'overflow-visible' : 'overflow-hidden'
      )}
    >
      {/* Video Element - no onClick; tap handled by overlay */}
      <video
        ref={videoRef}
        className="w-full h-full video-subtitles"
        crossOrigin="anonymous"
        style={{ ['--subtitle-position' as string]: subtitlePosition }}
        poster={poster}
        onPlay={() => {
          setIsPlaying(true);
          setIsLoading(false);
        }}
        onPlaying={() => setIsLoading(false)}
        onPause={() => setIsPlaying(false)}
        onWaiting={() => setIsLoading(true)}
        onTimeUpdate={handleTimeUpdate}
        onEnded={onEnded}
      />

      {/* Tap overlay: sides = show/hide bar, center = play/pause; touch resets auto-hide */}
      <div
        className="absolute inset-0 z-[1] cursor-pointer"
        onClick={(e) => {
          e.stopPropagation();
          handleContainerTap(e.clientX);
        }}
        onTouchEnd={(e) => {
          if (e.changedTouches[0]) {
            e.preventDefault();
            handleContainerTap(e.changedTouches[0].clientX);
          }
        }}
        onTouchMove={() => resetHideTimer()}
        aria-hidden
      />

      {/* Loading Spinner - click to stop loading and show stop state */}
      {isLoading && (
        <div
          className="absolute inset-0 z-[2] flex items-center justify-center bg-black/50 cursor-pointer"
          onClick={(e) => {
            e.stopPropagation();
            setIsLoading(false);
            videoRef.current?.pause();
            resetHideTimer();
          }}
          onTouchEnd={(e) => {
            if (e.changedTouches[0]) {
              e.preventDefault();
              setIsLoading(false);
              videoRef.current?.pause();
              resetHideTimer();
            }
          }}
          onTouchMove={() => resetHideTimer()}
          aria-label="Stop loading"
        >
          <div className="animate-spin rounded-full h-16 w-16 border-t-2 border-b-2 border-blue-500" />
        </div>
      )}

      {/* Play Button Overlay - single play icon when paused (at start or mid-video) */}
      {!isPlaying && !isLoading && (
        <div
          className="absolute inset-0 z-[2] flex items-center justify-center bg-black/30 cursor-pointer"
          onClick={(e) => {
            e.stopPropagation();
            handleContainerTap(e.clientX);
          }}
          onTouchEnd={(e) => {
            if (e.changedTouches[0]) {
              e.preventDefault();
              handleContainerTap(e.changedTouches[0].clientX);
            }
          }}
          onTouchMove={() => resetHideTimer()}
        >
          <div className="w-14 h-14 sm:w-20 sm:h-20 rounded-full bg-blue-600 flex items-center justify-center pointer-events-none">
            <Play className="w-7 h-7 sm:w-10 sm:h-10 text-white ml-0.5 sm:ml-1" />
          </div>
        </div>
      )}

      {/* Pause icon overlay - when playing + controls visible; tap to pause; hides with controls */}
      {isPlaying && showControls && (
        <div
          className="absolute inset-0 z-[2] flex items-center justify-center pointer-events-none"
          aria-hidden
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              togglePlay();
              resetHideTimer();
            }}
            onTouchEnd={(e) => {
              if (e.changedTouches[0]) {
                e.preventDefault();
                togglePlay();
                resetHideTimer();
              }
            }}
            className="pointer-events-auto w-14 h-14 sm:w-20 sm:h-20 rounded-full bg-blue-600 flex items-center justify-center cursor-pointer hover:bg-blue-500 transition-colors"
            aria-label="Pause"
          >
            <Pause className="w-7 h-7 sm:w-10 sm:h-10 text-white" />
          </button>
        </div>
      )}

      {/* Skip Intro / Skip Outro overlays (AniWatch-style) - right side of video */}
      {(showSkipIntro || showSkipOutro) && (showControls || !isPlaying) && (
        <div className="absolute right-2 sm:right-4 bottom-16 sm:bottom-20 z-[3] flex flex-col gap-1.5 sm:gap-2">
          {showSkipIntro && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                skipIntro();
              }}
              className="px-3 py-1.5 sm:px-4 sm:py-2 rounded bg-white/90 hover:bg-white text-gray-900 font-semibold text-xs sm:text-sm shadow-lg transition-colors flex items-center gap-2"
              aria-label="Skip intro"
            >
              Skip Intro
            </button>
          )}
          {showSkipOutro && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                skipOutro();
              }}
              className="px-3 py-1.5 sm:px-4 sm:py-2 rounded bg-white/90 hover:bg-white text-gray-900 font-semibold text-xs sm:text-sm shadow-lg transition-colors flex items-center gap-2"
              aria-label="Skip outro / Next episode"
            >
              Next Episode
            </button>
          )}
        </div>
      )}

      {/* Controls - z-10 so above tap overlay; overflow-visible when settings open so menu is not clipped */}
      <div
        className={cn(
          'absolute bottom-0 left-0 right-0 z-10 bg-gradient-to-t from-black/90 via-black/50 to-transparent p-3 sm:p-4 transition-opacity duration-300',
          showControls || !isPlaying || currentTime === 0 || isLoading ? 'opacity-100' : 'opacity-0 pointer-events-none',
          showSettings && 'overflow-visible'
        )}
      >
        {/* Progress Bar - always show track; when duration=0 show gray placeholder during fetch */}
        <div className="relative w-full mb-2 min-h-6 flex items-center overflow-visible">
          {/* Base track - always visible (gray when loading, or behind segments when loaded) */}
          <div
            className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-1 rounded-lg pointer-events-none bg-gray-600"
            aria-hidden
          />
          {/* Intro (dark blue) | main (gray) | outro (dark blue) - behind, only when data available */}
          {duration > 0 && (hasIntro || hasOutro) && (
            <div
              className="absolute left-0 right-0 h-1 rounded-lg pointer-events-none"
              style={{
                top: '50%',
                transform: 'translateY(-50%)',
                background: (() => {
                  const introStartPct = hasIntro ? (introStart / duration) * 100 : 0;
                  const introEndPct = hasIntro ? Math.min(100, (introEndSeconds! / duration) * 100) : 0;
                  const outroStartPct = hasOutro ? Math.max(0, ((duration - outroLengthSeconds!) / duration) * 100) : 100;
                  const parts: string[] = [];
                  if (hasIntro && introStartPct > 0) parts.push(`rgb(75, 85, 99) 0%, rgb(75, 85, 99) ${introStartPct}%`);
                  if (hasIntro) parts.push(`rgb(30, 64, 175) ${introStartPct}%, rgb(30, 64, 175) ${introEndPct}%`);
                  parts.push(`rgb(75, 85, 99) ${introEndPct}%, rgb(75, 85, 99) ${outroStartPct}%`);
                  if (hasOutro) parts.push(`rgb(30, 64, 175) ${outroStartPct}%, rgb(30, 64, 175) 100%`);
                  return `linear-gradient(to right, ${parts.join(', ')})`;
                })(),
              }}
              aria-hidden
            />
          )}
          {/* Played portion = light blue */}
          {duration > 0 && (
            <div
              className="absolute left-0 top-1/2 -translate-y-1/2 h-1 rounded-l-lg pointer-events-none bg-blue-300"
              style={{ width: `${(currentTime / duration) * 100}%` }}
              aria-hidden
            />
          )}
          {/* Intro/outro dark blue on top so always visible even over played bar - only when data available */}
          {duration > 0 && (hasIntro || hasOutro) && (
            <div
              className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-1 rounded-lg pointer-events-none"
              style={{
                background: (() => {
                  const introStartPct = hasIntro ? (introStart / duration) * 100 : 0;
                  const introEndPct = hasIntro ? Math.min(100, (introEndSeconds! / duration) * 100) : 0;
                  const outroStartPct = hasOutro ? Math.max(0, ((duration - outroLengthSeconds!) / duration) * 100) : 100;
                  const parts: string[] = [];
                  if (hasIntro && introStartPct > 0) parts.push(`transparent 0%, transparent ${introStartPct}%`);
                  if (hasIntro) parts.push(`rgb(30, 64, 175) ${introStartPct}%, rgb(30, 64, 175) ${introEndPct}%`);
                  parts.push(`transparent ${introEndPct}%, transparent ${outroStartPct}%`);
                  if (hasOutro) parts.push(`rgb(30, 64, 175) ${outroStartPct}%, rgb(30, 64, 175) 100%`);
                  return `linear-gradient(to right, ${parts.join(', ')})`;
                })(),
              }}
              aria-hidden
            />
          )}
          <input
            type="range"
            min="0"
            max={duration > 0 ? duration : 1}
            value={currentTime}
            onChange={handleSeek}
            step={0.1}
            disabled={duration <= 0}
            className="relative w-full h-1 rounded-lg appearance-none cursor-pointer bg-transparent disabled:cursor-default disabled:opacity-70 [&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:rounded-lg [&::-webkit-slider-runnable-track]:bg-transparent [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-blue-600 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:border-0 [&::-webkit-slider-thumb]:mt-[-6px] [&::-webkit-slider-thumb]:block [&::-moz-range-track]:h-1 [&::-moz-range-track]:rounded-lg [&::-moz-range-track]:bg-transparent [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-blue-600 [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:cursor-pointer"
          />
        </div>

        {/* Control Buttons */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 sm:gap-3">
            {/* Play/Pause */}
            <button
              onClick={togglePlay}
              className="text-white hover:text-blue-400 transition-colors"
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? <Pause className="w-5 h-5 sm:w-6 sm:h-6" /> : <Play className="w-5 h-5 sm:w-6 sm:h-6" />}
            </button>

            {/* Volume - mute button only on mobile; slider shown on sm+ */}
            <div className="flex items-center gap-2">
              <button
                onClick={toggleMute}
                className="text-white hover:text-blue-400 transition-colors shrink-0"
                aria-label={isMuted ? 'Unmute' : 'Mute'}
              >
                {isMuted ? <VolumeX className="w-5 h-5 sm:w-6 sm:h-6" /> : <Volume2 className="w-5 h-5 sm:w-6 sm:h-6" />}
              </button>
              <input
                type="range"
                min="0"
                max="1"
                step="0.1"
                value={isMuted ? 0 : volume}
                onChange={handleVolumeChange}
                className="hidden sm:block w-20 h-1 bg-gray-600 rounded-lg appearance-none cursor-pointer accent-blue-600"
                aria-label="Volume"
              />
            </div>

            {/* Time */}
            <div className="text-white text-xs sm:text-sm">
              {formatTime(currentTime)} / {formatTime(duration)}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Skip Outro / Next Episode - in control bar when in outro range (Skip Intro uses floating overlay only) */}
            {showSkipOutro && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  skipOutro();
                }}
                className="text-white hover:text-blue-400 transition-colors flex items-center gap-1.5 px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-xs font-medium"
                aria-label="Next episode"
                title="Next episode"
              >
                <SkipForward className="w-5 h-5 sm:w-5 sm:h-5 shrink-0" />
                <span className="hidden sm:inline">Next Episode</span>
              </button>
            )}

            {/* Skip backward 10s */}
            <button
              onClick={skipBackward}
              className="text-white hover:text-blue-400 transition-colors flex items-center gap-1"
              aria-label="Rewind 10 seconds"
              title="Rewind 10 seconds"
            >
              <RotateCcw className="w-5 h-5 sm:w-6 sm:h-6" />
              <span className="text-xs font-medium hidden sm:inline">10</span>
            </button>

            {/* Skip forward 10s */}
            <button
              onClick={skipForward}
              className="text-white hover:text-blue-400 transition-colors flex items-center gap-1"
              aria-label="Forward 10 seconds"
              title="Forward 10 seconds"
            >
              <RotateCw className="w-5 h-5 sm:w-6 sm:h-6" />
              <span className="text-xs font-medium hidden sm:inline">10</span>
            </button>

            {/* Settings Button + Menu (ref for click-outside) */}
            <div ref={settingsMenuRef} className="relative flex items-center">
              <button
                onClick={() => setShowSettings(!showSettings)}
                className="text-white hover:text-blue-400 transition-colors flex items-center justify-center px-1.5 shrink-0"
                aria-label="Settings"
              >
                <Settings className="w-5 h-5 sm:w-6 sm:h-6" />
              </button>

              {/* Settings Menu - fixed max-height for mobile, scroll inside, never clipped */}
              {showSettings && (
                <div
                  className="absolute bottom-full right-0 mb-2 bg-gray-900 rounded-lg shadow-xl border border-gray-700 min-w-[200px] overflow-y-auto overscroll-contain"
                  style={{ maxHeight: 'min(56vh, 320px)' }}
                >
                  {/* Quality Option */}
                  <button
                    onClick={() => {
                      setShowQualityMenu(!showQualityMenu);
                      setShowSubtitleMenu(false);
                    }}
                    className="w-full px-4 py-2 text-left text-white hover:bg-gray-800 flex items-center justify-between"
                  >
                    <span>Quality</span>
                    <span className="text-sm text-gray-400">
                      {sources.length > 1 ? currentQuality : 'Auto (HLS)'}
                    </span>
                  </button>

                  {/* Quality Submenu */}
                  {showQualityMenu && (
                    <div className="bg-gray-800 border-t border-gray-700">
                      {sources.length > 1 ? (
                        <>
                          <button
                            onClick={() => handleQualityChange('auto')}
                            className="w-full px-6 py-2 text-left text-white hover:bg-gray-700 flex items-center justify-between text-sm"
                          >
                            <span>Auto</span>
                            {currentQuality === 'auto' && <Check className="w-4 h-4" />}
                          </button>
                          {sources.map((source) => (
                            <button
                              key={source.quality}
                              onClick={() => handleQualityChange(source.quality)}
                              className="w-full px-6 py-2 text-left text-white hover:bg-gray-700 flex items-center justify-between text-sm"
                            >
                              <span>{source.quality}</span>
                              {currentQuality === source.quality && <Check className="w-4 h-4" />}
                            </button>
                          ))}
                        </>
                      ) : (
                        <div className="px-6 py-3 text-sm text-gray-400">
                          <p className="mb-1">HLS Adaptive Streaming</p>
                          <p className="text-xs">Quality adjusts automatically based on your connection speed</p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Subtitle Option */}
                  <button
                    onClick={() => {
                      setShowSubtitleMenu(!showSubtitleMenu);
                      setShowQualityMenu(false);
                    }}
                    className="w-full px-4 py-2 text-left text-white hover:bg-gray-800 flex items-center justify-between"
                  >
                    <span>Subtitles</span>
                    <span className="text-sm text-gray-400">
                      {currentSubtitle === 'off' ? 'Off' : currentSubtitle}
                    </span>
                  </button>

                  {/* Subtitle Submenu - scrollable when many options, fits in menu */}
                  {showSubtitleMenu && (
                    <div
                      className="bg-gray-800 border-t border-gray-700 overflow-y-auto overscroll-contain"
                      style={{ maxHeight: 'min(40vh, 240px)' }}
                    >
                      {playbackSubtitles.length > 0 ? (
                        <>
                          <button
                            onClick={() => handleSubtitleChange('off')}
                            className="w-full px-6 py-2 text-left text-white hover:bg-gray-700 flex items-center justify-between text-sm"
                          >
                            <span>Off</span>
                            {currentSubtitle === 'off' && <Check className="w-4 h-4" />}
                          </button>
                          {playbackSubtitles.map((subtitle) => (
                            <button
                              key={subtitle.url || subtitle.lang}
                              onClick={() => handleSubtitleChange(subtitle.lang)}
                              className="w-full px-6 py-2 text-left text-white hover:bg-gray-700 flex items-center justify-between text-sm"
                            >
                              <span>{subtitle.label || subtitle.lang}</span>
                              {currentSubtitle === subtitle.lang && <Check className="w-4 h-4" />}
                            </button>
                          ))}
                        </>
                      ) : (
                        <div className="px-6 py-3 text-sm text-gray-400">
                          <p>No external subtitles found</p>
                          <p className="text-xs mt-1">Subtitles may be embedded in video</p>
                          <p className="text-xs mt-1">Try switching servers or different episodes</p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Move subtitles up / down - thin slider; +/- buttons change value */}
                  <div className="px-4 py-3 border-t border-gray-700 text-center">
                    <p className="text-sm text-gray-400 mb-2">Move subtitles up / down</p>
                    <div className="flex items-center gap-2 min-h-[24px]">
                      <button
                        type="button"
                        onClick={() => setSubtitlePosition(Math.max(0, subtitlePosition - 10))}
                        className="text-gray-400 hover:text-white text-base font-light select-none shrink-0 self-center p-1 -m-1 rounded touch-manipulation"
                        aria-label="Move subtitles down"
                      >
                        −
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={subtitlePosition}
                        onChange={(e) => setSubtitlePosition(Number(e.target.value))}
                        style={{ ['--slider-fill' as string]: `${subtitlePosition}%` }}
                        className="subtitle-position-slider flex-1 min-w-0 self-center"
                        aria-label="Subtitle position: left is bottom, right is max top"
                      />
                      <button
                        type="button"
                        onClick={() => setSubtitlePosition(Math.min(100, subtitlePosition + 10))}
                        className="text-gray-400 hover:text-white text-base font-light select-none shrink-0 self-center p-1 -m-1 rounded touch-manipulation"
                        aria-label="Move subtitles up"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Fullscreen */}
            <button
              onClick={toggleFullscreen}
              className="text-white hover:text-blue-400 transition-colors"
            >
              <Maximize className="w-5 h-5 sm:w-6 sm:h-6" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
