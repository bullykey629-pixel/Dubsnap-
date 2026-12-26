package app.dubsnap.studio;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.database.Cursor;
import android.graphics.Color;
import android.media.MediaPlayer;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.text.Editable;
import android.text.TextWatcher;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.Spinner;
import android.widget.TextView;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.widget.NestedScrollView;
import androidx.media3.common.MediaItem;
import androidx.media3.common.Player;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.ui.PlayerView;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.AdSize;
import com.google.android.gms.ads.AdView;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.MobileAds;
import com.google.android.gms.ads.interstitial.InterstitialAd;
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback;
import com.google.android.material.bottomnavigation.BottomNavigationView;
import com.google.android.material.button.MaterialButton;
import com.google.android.material.progressindicator.LinearProgressIndicator;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Pure Native Android Studio / Material 3 implementation of DubSnap matching Web Preview UI/UX.
 * ZERO WebView: native Media3 ExoPlayer, custom WaveformTimelineView, RecyclerView editors,
 * direct MediaStore Downloads export, SharedPreferences persistence, HttpURLConnection REST API,
 * and conditional native Google AdMob SDK (only during dubbing or download).
 */
public class MainActivity extends AppCompatActivity {

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    // Navigation & Views
    private NestedScrollView viewStudio;
    private LinearLayout viewHistory, viewLanguages;
    private BottomNavigationView bottomNav;

    // Control Strip
    private Spinner spinnerSourceLang, spinnerTargetLang, spinnerVoice;
    private TextView tvBgVolume;
    private SeekBar seekBgVolume;
    private MaterialButton btnEngineAuto, btnEngineGemini, btnEngineBackup;

    // Video Stage (Empty + Monitor + Transport + Footer)
    private LinearLayout layoutEmptyVideo, layoutActiveVideo, layoutUrlForm;
    private EditText etVideoUrl;
    private TextView tvFileName, tvCaptionOverlay, tvCurrentTime, tvTotalDuration;
    private SeekBar seekVideoTimeline;
    private MaterialButton btnPlayPause, btnMuteToggle, btnCaptionsToggle, btnSpeedToggle;
    private MaterialButton btnTrackOriginal, btnTrackDubbed;

    private LinearLayout layoutProgress, layoutExportButtons;
    private TextView tvProgressLabel, tvProgressMeta, tvExportMeta;
    private LinearProgressIndicator progressBar;
    private MaterialButton btnDubNow, btnDownloadMp4;

    // Interactive Waveform Timeline
    private LinearLayout layoutTimelineCard;
    private WaveformTimelineView waveformTimeline;
    private TextView tvTimelineReadout;

    // Script & Dubbed Lines Editor
    private TextView tvScriptMeta, tvPasteHint;
    private LinearLayout layoutPasteDrawer, layoutHowItWorks, layoutReadyTranscribe;
    private EditText etPasteTranscript;
    private RecyclerView rvSegments;

    // History & Languages
    private EditText etSearchHistory, etSearchLang;
    private LinearLayout layoutEmptyHistory, layoutRegionChips;

    // Floating App Toast
    private LinearLayout layoutToast;
    private TextView tvToastIcon, tvNoticeBanner;

    // Native ExoPlayer & Audio Preview
    private PlayerView playerView;
    private ExoPlayer exoPlayer;
    private MediaPlayer clipPlayer;
    private Runnable playbackTicker;
    private boolean isUserScrubbing = false;

    // Native Google AdMob (shown ONLY during dubbing or downloading!)
    private FrameLayout adBannerSlot;
    private AdView bannerAdView;
    private InterstitialAd interstitialAd;
    private long lastInterstitialAt = 0L;

    // Data & Adapters
    private final List<Models.LanguageOption> sourceLangList = new ArrayList<>();
    private final List<Models.LanguageOption> filteredLanguages = new ArrayList<>(Models.LANGUAGES);
    private final List<Models.DubSegment> segments = new ArrayList<>();
    private final List<Models.DubHistoryItem> historyItems = new ArrayList<>();
    private final List<Models.DubHistoryItem> filteredHistory = new ArrayList<>();
    private SegmentAdapter segmentAdapter;
    private HistoryAdapter historyAdapter;
    private LanguageAdapter languageAdapter;

    // Active Project State
    private String sourceLang = "auto";
    private String targetLang = "hi";
    private String selectedVoice = "Kore";
    private String engineMode = "auto";
    private String selectedRegion = "All";
    private double bgVolume = 0.10;
    private double videoDurationSec = 12.0;
    private float[] currentPeaks = null;
    private String cachedExtractedWavB64 = null;

    private boolean isDemo = false;
    private boolean isBusy = false;
    private boolean showDubbedTrack = false;
    private boolean isMuted = false;
    private boolean showCaptions = true;
    private int speedIndex = 1;
    private final float[] speedOptions = new float[]{0.75f, 1.0f, 1.25f, 1.5f, 2.0f};
    private long dubbingStartedAtMs = 0L;
    private int currentPct = 0;

    private Uri pickedVideoUri = null;
    private String pickedFileName = "";
    private long pickedFileSize = 0L;
    private String uploadedVideoId = null;
    private Models.MuxResult latestMux = null;
    private File cachedDubbedMp4 = null;

    private ActivityResultLauncher<String[]> videoPickerLauncher;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        bindViews();
        initAdMob();
        initExoPlayer();
        initSpinners();
        initRegionChips();
        initAdapters();
        initVideoPicker();
        wireEvents();

        updateEngineSegmentedUi();
        updateTrackSwitchUi();
        historyItems.addAll(HistoryStore.load(this));
        refreshHistoryUi();
        refreshSegmentsUi();
        startPlaybackTicker();

        executor.execute(() -> {
            ApiClient.ensureReachableBackend();
            try {
                JSONObject st = ApiClient.fetchStatus();
                if (st.optBoolean("geminiQuotaExhausted", false)) {
                    mainHandler.post(() -> showToast("info", "Gemini limit active — Auto Backup Engine ready."));
                }
            } catch (Exception ignored) {}
        });
    }

    private void bindViews() {
        viewStudio = findViewById(R.id.viewStudio);
        viewHistory = findViewById(R.id.viewHistory);
        viewLanguages = findViewById(R.id.viewLanguages);
        bottomNav = findViewById(R.id.bottomNav);
        adBannerSlot = findViewById(R.id.adBannerSlot);

        spinnerSourceLang = findViewById(R.id.spinnerSourceLang);
        spinnerTargetLang = findViewById(R.id.spinnerTargetLang);
        spinnerVoice = findViewById(R.id.spinnerVoice);
        tvBgVolume = findViewById(R.id.tvBgVolume);
        seekBgVolume = findViewById(R.id.seekBgVolume);
        btnEngineAuto = findViewById(R.id.btnEngineAuto);
        btnEngineGemini = findViewById(R.id.btnEngineGemini);
        btnEngineBackup = findViewById(R.id.btnEngineBackup);

        layoutEmptyVideo = findViewById(R.id.layoutEmptyVideo);
        layoutActiveVideo = findViewById(R.id.layoutActiveVideo);
        layoutUrlForm = findViewById(R.id.layoutUrlForm);
        etVideoUrl = findViewById(R.id.etVideoUrl);
        tvFileName = findViewById(R.id.tvFileName);
        playerView = findViewById(R.id.playerView);
        tvCaptionOverlay = findViewById(R.id.tvCaptionOverlay);
        tvCurrentTime = findViewById(R.id.tvCurrentTime);
        tvTotalDuration = findViewById(R.id.tvTotalDuration);
        seekVideoTimeline = findViewById(R.id.seekVideoTimeline);
        btnPlayPause = findViewById(R.id.btnPlayPause);
        btnMuteToggle = findViewById(R.id.btnMuteToggle);
        btnCaptionsToggle = findViewById(R.id.btnCaptionsToggle);
        btnSpeedToggle = findViewById(R.id.btnSpeedToggle);
        btnTrackOriginal = findViewById(R.id.btnTrackOriginal);
        btnTrackDubbed = findViewById(R.id.btnTrackDubbed);

        layoutProgress = findViewById(R.id.layoutProgress);
        tvProgressLabel = findViewById(R.id.tvProgressLabel);
        tvProgressMeta = findViewById(R.id.tvProgressMeta);
        progressBar = findViewById(R.id.progressBar);
        btnDubNow = findViewById(R.id.btnDubNow);
        layoutExportButtons = findViewById(R.id.layoutExportButtons);
        btnDownloadMp4 = findViewById(R.id.btnDownloadMp4);
        tvExportMeta = findViewById(R.id.tvExportMeta);

        layoutTimelineCard = findViewById(R.id.layoutTimelineCard);
        waveformTimeline = findViewById(R.id.waveformTimeline);
        tvTimelineReadout = findViewById(R.id.tvTimelineReadout);

        tvScriptMeta = findViewById(R.id.tvScriptMeta);
        tvPasteHint = findViewById(R.id.tvPasteHint);
        layoutPasteDrawer = findViewById(R.id.layoutPasteDrawer);
        layoutHowItWorks = findViewById(R.id.layoutHowItWorks);
        layoutReadyTranscribe = findViewById(R.id.layoutReadyTranscribe);
        etPasteTranscript = findViewById(R.id.etPasteTranscript);
        rvSegments = findViewById(R.id.rvSegments);

        etSearchHistory = findViewById(R.id.etSearchHistory);
        etSearchLang = findViewById(R.id.etSearchLang);
        layoutEmptyHistory = findViewById(R.id.layoutEmptyHistory);
        layoutRegionChips = findViewById(R.id.layoutRegionChips);

        layoutToast = findViewById(R.id.layoutToast);
        tvToastIcon = findViewById(R.id.tvToastIcon);
        tvNoticeBanner = findViewById(R.id.tvNoticeBanner);
    }

    private void initAdMob() {
        MobileAds.initialize(this, status -> preloadInterstitial());
    }

    private void preloadInterstitial() {
        InterstitialAd.load(
                this,
                BuildConfig.ADMOB_INTERSTITIAL_ID,
                new AdRequest.Builder().build(),
                new InterstitialAdLoadCallback() {
                    @Override
                    public void onAdLoaded(@NonNull InterstitialAd ad) {
                        interstitialAd = ad;
                    }

                    @Override
                    public void onAdFailedToLoad(@NonNull LoadAdError error) {
                        interstitialAd = null;
                    }
                }
        );
    }

    private void showDubbingBannerAd() {
        mainHandler.post(() -> {
            if (bannerAdView == null) {
                bannerAdView = new AdView(this);
                bannerAdView.setAdSize(AdSize.BANNER);
                bannerAdView.setAdUnitId(BuildConfig.ADMOB_BANNER_ID);
                adBannerSlot.removeAllViews();
                FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        Gravity.CENTER_HORIZONTAL
                );
                adBannerSlot.addView(bannerAdView, lp);
                bannerAdView.loadAd(new AdRequest.Builder().build());
            }
            adBannerSlot.setVisibility(View.VISIBLE);
        });
    }

    private void hideDubbingBannerAd() {
        mainHandler.post(() -> adBannerSlot.setVisibility(View.GONE));
    }

    private void showDownloadInterstitialIfReady() {
        long now = System.currentTimeMillis();
        if (interstitialAd != null && now - lastInterstitialAt > 15000L) {
            lastInterstitialAt = now;
            interstitialAd.show(this);
            interstitialAd = null;
            preloadInterstitial();
        } else if (interstitialAd == null) {
            preloadInterstitial();
        }
    }

    private void initExoPlayer() {
        exoPlayer = new ExoPlayer.Builder(this).build();
        playerView.setPlayer(exoPlayer);
        exoPlayer.addListener(new Player.Listener() {
            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                btnPlayPause.setText(isPlaying ? "❚❚" : "▶");
            }

            @Override
            public void onPlaybackStateChanged(int playbackState) {
                if (playbackState == Player.STATE_READY) {
                    long durMs = exoPlayer.getDuration();
                    if (durMs > 500L) {
                        videoDurationSec = durMs / 1000.0;
                        updateDurationUi();
                    }
                } else if (playbackState == Player.STATE_ENDED) {
                    btnPlayPause.setText("▶");
                }
            }
        });
    }

    private void initSpinners() {
        sourceLangList.add(new Models.LanguageOption("auto", "Auto Detect", "Auto", "Global"));
        sourceLangList.addAll(Models.LANGUAGES);

        ArrayAdapter<Models.LanguageOption> srcAdapter = new ArrayAdapter<>(
                this, android.R.layout.simple_spinner_dropdown_item, sourceLangList);
        spinnerSourceLang.setAdapter(srcAdapter);

        ArrayAdapter<Models.LanguageOption> tgtAdapter = new ArrayAdapter<>(
                this, android.R.layout.simple_spinner_dropdown_item, Models.LANGUAGES);
        spinnerTargetLang.setAdapter(tgtAdapter);
        spinnerTargetLang.setSelection(0);

        ArrayAdapter<Models.VoiceOption> voiceAdapter = new ArrayAdapter<>(
                this, android.R.layout.simple_spinner_dropdown_item, Models.VOICES);
        spinnerVoice.setAdapter(voiceAdapter);
    }

    private void initRegionChips() {
        Set<String> regions = new LinkedHashSet<>();
        regions.add("All");
        for (Models.LanguageOption l : Models.LANGUAGES) {
            regions.add(l.region);
        }
        layoutRegionChips.removeAllViews();
        float d = getResources().getDisplayMetrics().density;
        for (final String region : regions) {
            MaterialButton chip = new MaterialButton(this);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, Math.round(32 * d));
            lp.setMargins(Math.round(2 * d), 0, Math.round(2 * d), 0);
            chip.setLayoutParams(lp);
            chip.setInsetTop(0);
            chip.setInsetBottom(0);
            chip.setMinWidth(0);
            chip.setMinHeight(0);
            chip.setElevation(0f);
            chip.setStateListAnimator(null);
            chip.setPadding(Math.round(12 * d), 0, Math.round(12 * d), 0);
            chip.setCornerRadius(Math.round(10 * d));
            chip.setStrokeWidth(0);
            chip.setAllCaps(false);
            chip.setTextSize(12f);
            chip.setText(region);
            chip.setTag(region);
            chip.setOnClickListener(v -> {
                selectedRegion = region;
                updateRegionChipsUi();
                filterLanguages();
            });
            layoutRegionChips.addView(chip);
        }
        updateRegionChipsUi();
    }

    private void updateRegionChipsUi() {
        for (int i = 0; i < layoutRegionChips.getChildCount(); i++) {
            View child = layoutRegionChips.getChildAt(i);
            if (!(child instanceof MaterialButton)) continue;
            MaterialButton b = (MaterialButton) child;
            boolean active = selectedRegion.equals(b.getTag());
            b.setBackgroundTintList(ColorStateList.valueOf(active ? 0xFF4F46E5 : Color.TRANSPARENT));
            b.setTextColor(active ? 0xFFFFFFFF : 0xFF475569);
        }
    }

    private void initAdapters() {
        rvSegments.setLayoutManager(new LinearLayoutManager(this));
        segmentAdapter = new SegmentAdapter(segments, new SegmentAdapter.Listener() {
            @Override
            public void onSeekToSegment(double startSec) {
                seekVideoToSec(startSec);
            }

            @Override
            public void onPlayClip(Models.DubSegment segment) {
                playBase64AudioClip(segment.audioBase64, segment.audioMimeType);
            }

            @Override
            public void onRedubSegment(Models.DubSegment segment, int position) {
                redubSingleSegment(segment, position);
            }

            @Override
            public void onDeleteSegment(int position) {
                if (position >= 0 && position < segments.size()) {
                    segments.remove(position);
                    clearMuxOutput();
                    refreshSegmentsUi();
                }
            }
        });
        rvSegments.setAdapter(segmentAdapter);

        RecyclerView rvHistory = findViewById(R.id.rvHistory);
        rvHistory.setLayoutManager(new LinearLayoutManager(this));
        historyAdapter = new HistoryAdapter(filteredHistory, new HistoryAdapter.Listener() {
            @Override
            public void onReopen(Models.DubHistoryItem item) {
                sourceLang = item.sourceLang;
                targetLang = item.targetLang;
                selectedVoice = item.voice;
                pickedFileName = item.fileName;
                if (item.durationSec > 0) videoDurationSec = item.durationSec;
                segments.clear();
                for (Models.DubSegment s : item.segments) {
                    Models.DubSegment copy = new Models.DubSegment(s.id, s.start, s.end, s.originalText);
                    copy.translatedText = s.translatedText;
                    segments.add(copy);
                }
                clearMuxOutput();
                syncSpinnersFromState();
                refreshSegmentsUi();
                bottomNav.setSelectedItemId(R.id.nav_studio);
                showToast("info", "Loaded script for " + item.fileName);
            }

            @Override
            public void onExportSrt(Models.DubHistoryItem item) {
                String srt = Models.generateSrt(item.segments);
                if (srt.isEmpty()) {
                    showToast("error", "No subtitle lines in this record.");
                    return;
                }
                String fileName = "dubsnap_" + item.targetLang + "_" + System.currentTimeMillis() + ".srt";
                executor.execute(() -> saveBytesToDownloads(fileName, "text/plain", srt.getBytes(StandardCharsets.UTF_8)));
            }

            @Override
            public void onDelete(Models.DubHistoryItem item) {
                historyItems.remove(item);
                HistoryStore.save(MainActivity.this, historyItems);
                refreshHistoryUi();
            }
        });
        rvHistory.setAdapter(historyAdapter);

        RecyclerView rvLanguages = findViewById(R.id.rvLanguages);
        rvLanguages.setLayoutManager(new LinearLayoutManager(this));
        languageAdapter = new LanguageAdapter(filteredLanguages, option -> {
            if (!option.code.equalsIgnoreCase(targetLang)) {
                targetLang = option.code;
                clearMuxOutput();
            }
            languageAdapter.setSelectedCode(targetLang);
            syncSpinnersFromState();
            refreshSegmentsUi();
            bottomNav.setSelectedItemId(R.id.nav_studio);
            showToast("info", "Target language set to " + option.displayName());
        });
        rvLanguages.setAdapter(languageAdapter);
    }

    private void initVideoPicker() {
        videoPickerLauncher = registerForActivityResult(
                new ActivityResultContracts.OpenDocument(),
                uri -> {
                    if (uri == null) return;
                    handlePickedVideo(uri);
                }
        );
    }

    private void wireEvents() {
        findViewById(R.id.btnNewVideo).setOnClickListener(v -> resetStudio());
        findViewById(R.id.btnPickVideo).setOnClickListener(v -> videoPickerLauncher.launch(new String[]{"video/*"}));
        findViewById(R.id.btnPasteUrl).setOnClickListener(v -> {
            boolean nextVisible = layoutUrlForm.getVisibility() != View.VISIBLE;
            layoutUrlForm.setVisibility(nextVisible ? View.VISIBLE : View.GONE);
        });
        findViewById(R.id.btnLoadUrl).setOnClickListener(v -> {
            String rawUrl = etVideoUrl.getText() == null ? "" : etVideoUrl.getText().toString().trim();
            loadRemoteVideoUrl(rawUrl);
        });
        findViewById(R.id.btnDemoRow).setOnClickListener(v -> loadDemoVideo());
        findViewById(R.id.btnLoadDemo).setOnClickListener(v -> loadDemoVideo());
        findViewById(R.id.tvReplaceVideo).setOnClickListener(v -> videoPickerLauncher.launch(new String[]{"video/*"}));
        findViewById(R.id.btnEmptyGoStudio).setOnClickListener(v -> bottomNav.setSelectedItemId(R.id.nav_studio));

        findViewById(R.id.btnSwapLangs).setOnClickListener(v -> swapLanguages());
        findViewById(R.id.btnPasteScript).setOnClickListener(v -> togglePasteDrawer(layoutPasteDrawer.getVisibility() != View.VISIBLE));
        findViewById(R.id.tvPasteManuallyLink).setOnClickListener(v -> togglePasteDrawer(true));
        findViewById(R.id.btnEmptyPasteScript).setOnClickListener(v -> togglePasteDrawer(true));
        findViewById(R.id.btnCancelPaste).setOnClickListener(v -> togglePasteDrawer(false));
        findViewById(R.id.btnApplyPaste).setOnClickListener(v -> applyInlinePasteTranscript());

        findViewById(R.id.btnAddLine).setOnClickListener(v -> addBlankSegment());
        findViewById(R.id.btnEmptyAddLine).setOnClickListener(v -> addBlankSegment());

        btnDubNow.setOnClickListener(v -> startDubbingPipeline());
        findViewById(R.id.btnRedubVideo).setOnClickListener(v -> startDubbingPipeline());
        btnDownloadMp4.setOnClickListener(v -> downloadDubbedMp4());
        findViewById(R.id.btnExportWav).setOnClickListener(v -> exportWavFile());
        findViewById(R.id.btnExportSrt).setOnClickListener(v -> exportSrtFile());

        // Custom Transport Deck
        findViewById(R.id.frameVideoStage).setOnClickListener(v -> togglePlayPause());
        btnPlayPause.setOnClickListener(v -> togglePlayPause());
        findViewById(R.id.btnBack2s).setOnClickListener(v -> seekVideoToSec(Math.max(0.0, getExoCurrentSec() - 2.0)));
        findViewById(R.id.btnFwd2s).setOnClickListener(v -> seekVideoToSec(Math.min(Math.max(1.0, videoDurationSec), getExoCurrentSec() + 2.0)));

        waveformTimeline.setOnSeekListener(this::seekVideoToSec);

        seekVideoTimeline.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar sb, int progress, boolean fromUser) {
                if (fromUser) {
                    double target = (progress / 1000.0) * Math.max(1.0, videoDurationSec);
                    tvCurrentTime.setText(Models.formatTimecode(target));
                    tvTimelineReadout.setText(Models.formatTimecode(target) + " / " + Models.formatTimecode(videoDurationSec));
                    waveformTimeline.setCurrentTimeSec(target);
                }
            }

            @Override
            public void onStartTrackingTouch(SeekBar sb) {
                isUserScrubbing = true;
            }

            @Override
            public void onStopTrackingTouch(SeekBar sb) {
                isUserScrubbing = false;
                double target = (sb.getProgress() / 1000.0) * Math.max(1.0, videoDurationSec);
                seekVideoToSec(target);
            }
        });

        btnMuteToggle.setOnClickListener(v -> {
            isMuted = !isMuted;
            if (exoPlayer != null) exoPlayer.setVolume(isMuted ? 0f : 1f);
            updateMuteCaptionsButtonsUi();
        });

        btnCaptionsToggle.setOnClickListener(v -> {
            showCaptions = !showCaptions;
            if (!showCaptions) tvCaptionOverlay.setVisibility(View.GONE);
            updateMuteCaptionsButtonsUi();
        });

        btnSpeedToggle.setOnClickListener(v -> {
            speedIndex = (speedIndex + 1) % speedOptions.length;
            float spd = speedOptions[speedIndex];
            if (exoPlayer != null) exoPlayer.setPlaybackSpeed(spd);
            btnSpeedToggle.setText((spd == (int) spd ? String.valueOf((int) spd) : String.valueOf(spd)) + "x");
        });

        // A/B Audio Switch
        btnTrackOriginal.setOnClickListener(v -> {
            if (!showDubbedTrack) return;
            showDubbedTrack = false;
            updateTrackSwitchUi();
            loadCurrentTrackIntoExoPlayer(true);
        });
        btnTrackDubbed.setOnClickListener(v -> {
            if (showDubbedTrack || (cachedDubbedMp4 == null && latestMux == null)) return;
            showDubbedTrack = true;
            updateTrackSwitchUi();
            loadCurrentTrackIntoExoPlayer(true);
        });

        // Engine Segmented Switch
        btnEngineAuto.setOnClickListener(v -> setEngineMode("auto"));
        btnEngineGemini.setOnClickListener(v -> setEngineMode("gemini"));
        btnEngineBackup.setOnClickListener(v -> setEngineMode("backup"));

        spinnerSourceLang.setOnItemSelectedListener(simpleSelect(pos -> sourceLang = sourceLangList.get(pos).code));
        spinnerTargetLang.setOnItemSelectedListener(simpleSelect(pos -> {
            String nextCode = Models.LANGUAGES.get(pos).code;
            if (!nextCode.equalsIgnoreCase(targetLang)) {
                targetLang = nextCode;
                clearMuxOutput();
            }
            languageAdapter.setSelectedCode(targetLang);
            refreshSegmentsUi();
        }));
        spinnerVoice.setOnItemSelectedListener(simpleSelect(pos -> {
            String nextVoice = Models.VOICES.get(pos).id;
            if (!nextVoice.equals(selectedVoice)) {
                selectedVoice = nextVoice;
                clearMuxOutput();
            }
        }));

        seekBgVolume.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar sb, int progress, boolean fromUser) {
                bgVolume = progress / 100.0;
                tvBgVolume.setText("BG " + progress + "%");
            }

            @Override public void onStartTrackingTouch(SeekBar sb) {}
            @Override public void onStopTrackingTouch(SeekBar sb) {}
        });

        etSearchHistory.addTextChangedListener(simpleTextWatcher(this::filterHistory));
        etSearchLang.addTextChangedListener(simpleTextWatcher(this::filterLanguages));
        findViewById(R.id.btnDismissToast).setOnClickListener(v -> hideToast());

        bottomNav.setOnItemSelectedListener(item -> {
            int id = item.getItemId();
            viewStudio.setVisibility(id == R.id.nav_studio ? View.VISIBLE : View.GONE);
            viewHistory.setVisibility(id == R.id.nav_history ? View.VISIBLE : View.GONE);
            viewLanguages.setVisibility(id == R.id.nav_languages ? View.VISIBLE : View.GONE);
            return true;
        });
    }

    private void setEngineMode(String mode) {
        engineMode = mode;
        updateEngineSegmentedUi();
        refreshSegmentsUi();
    }

    private void updateEngineSegmentedUi() {
        styleSegmentButton(btnEngineAuto, "auto".equals(engineMode), 0xFF4F46E5);
        styleSegmentButton(btnEngineGemini, "gemini".equals(engineMode), 0xFF0D9488);
        styleSegmentButton(btnEngineBackup, "backup".equals(engineMode), 0xFFF59E0B);
    }

    private void styleSegmentButton(MaterialButton btn, boolean active, int activeColor) {
        btn.setBackgroundTintList(ColorStateList.valueOf(active ? activeColor : Color.TRANSPARENT));
        btn.setTextColor(active ? 0xFFFFFFFF : 0xFF475569);
    }

    private void updateTrackSwitchUi() {
        boolean hasDub = (cachedDubbedMp4 != null && cachedDubbedMp4.exists()) || latestMux != null;
        btnTrackDubbed.setEnabled(hasDub);
        if (!showDubbedTrack) {
            btnTrackOriginal.setBackgroundTintList(ColorStateList.valueOf(0xFF4F46E5));
            btnTrackOriginal.setTextColor(0xFFFFFFFF);
            btnTrackDubbed.setBackgroundTintList(ColorStateList.valueOf(Color.TRANSPARENT));
            btnTrackDubbed.setTextColor(hasDub ? 0xFF0F766E : 0xFF94A3B8);
        } else {
            btnTrackOriginal.setBackgroundTintList(ColorStateList.valueOf(Color.TRANSPARENT));
            btnTrackOriginal.setTextColor(0xFF4338CA);
            btnTrackDubbed.setBackgroundTintList(ColorStateList.valueOf(0xFF0D9488));
            btnTrackDubbed.setTextColor(0xFFFFFFFF);
        }
    }

    private void updateMuteCaptionsButtonsUi() {
        if (isMuted) {
            btnMuteToggle.setText("Muted");
            btnMuteToggle.setBackgroundTintList(ColorStateList.valueOf(0xFFFFF1F2));
            btnMuteToggle.setStrokeColor(ColorStateList.valueOf(0xFFFECDD3));
            btnMuteToggle.setTextColor(0xFFE11D48);
        } else {
            btnMuteToggle.setText("Sound");
            btnMuteToggle.setBackgroundTintList(ColorStateList.valueOf(Color.TRANSPARENT));
            btnMuteToggle.setStrokeColor(ColorStateList.valueOf(0xFFDDE4F0));
            btnMuteToggle.setTextColor(0xFF475569);
        }
        if (showCaptions) {
            btnCaptionsToggle.setText("Captions");
            btnCaptionsToggle.setBackgroundTintList(ColorStateList.valueOf(0xFFF0FDFA));
            btnCaptionsToggle.setStrokeColor(ColorStateList.valueOf(0xFF99F6E4));
            btnCaptionsToggle.setTextColor(0xFF0F766E);
        } else {
            btnCaptionsToggle.setText("CC Off");
            btnCaptionsToggle.setBackgroundTintList(ColorStateList.valueOf(Color.TRANSPARENT));
            btnCaptionsToggle.setStrokeColor(ColorStateList.valueOf(0xFFDDE4F0));
            btnCaptionsToggle.setTextColor(0xFF475569);
        }
    }

    private void togglePasteDrawer(boolean show) {
        if (show) {
            tvPasteHint.setText("Paste full transcript in any language (auto-split to "
                    + Models.formatTimecode(videoDurationSec) + ")");
            layoutPasteDrawer.setVisibility(View.VISIBLE);
            etPasteTranscript.requestFocus();
        } else {
            layoutPasteDrawer.setVisibility(View.GONE);
        }
    }

    private void applyInlinePasteTranscript() {
        String raw = etPasteTranscript.getText() == null ? "" : etPasteTranscript.getText().toString().trim();
        if (raw.isEmpty()) return;
        double dur = Math.max(2.0, videoDurationSec);
        List<Models.DubSegment> parsed = Models.splitTranscript(raw, dur);
        if (!parsed.isEmpty()) {
            segments.clear();
            segments.addAll(parsed);
            clearMuxOutput();
            etPasteTranscript.setText("");
            layoutPasteDrawer.setVisibility(View.GONE);
            refreshSegmentsUi();
            showToast("success", "Split into " + parsed.size() + " timed lines. Tap Dub Video Now!");
        }
    }

    private void clearCachedDubbedMp4() {
        if (cachedDubbedMp4 != null) {
            //noinspection ResultOfMethodCallIgnored
            cachedDubbedMp4.delete();
            cachedDubbedMp4 = null;
        }
    }

    private void clearMuxOutput() {
        latestMux = null;
        clearCachedDubbedMp4();
        btnDubNow.setVisibility(View.VISIBLE);
        layoutExportButtons.setVisibility(View.GONE);
        tvExportMeta.setVisibility(View.GONE);
        if (showDubbedTrack) {
            showDubbedTrack = false;
            loadCurrentTrackIntoExoPlayer(true);
        }
        updateTrackSwitchUi();
    }

    private void resetStudio() {
        stopClipPlayer();
        if (exoPlayer != null) {
            exoPlayer.stop();
            exoPlayer.clearMediaItems();
        }
        pickedVideoUri = null;
        pickedFileName = "";
        pickedFileSize = 0L;
        uploadedVideoId = null;
        cachedExtractedWavB64 = null;
        currentPeaks = null;
        videoDurationSec = 12.0;
        isDemo = false;
        latestMux = null;
        clearCachedDubbedMp4();
        showDubbedTrack = false;
        isMuted = false;
        showCaptions = true;
        speedIndex = 1;
        segments.clear();

        layoutEmptyVideo.setVisibility(View.VISIBLE);
        layoutActiveVideo.setVisibility(View.GONE);
        layoutTimelineCard.setVisibility(View.GONE);
        layoutUrlForm.setVisibility(View.GONE);
        layoutPasteDrawer.setVisibility(View.GONE);
        layoutExportButtons.setVisibility(View.GONE);
        tvExportMeta.setVisibility(View.GONE);
        btnDubNow.setVisibility(View.VISIBLE);
        btnDubNow.setEnabled(true);
        btnPlayPause.setText("▶");
        btnSpeedToggle.setText("1x");
        seekVideoTimeline.setProgress(0);
        tvCurrentTime.setText("00:00.0");

        updateMuteCaptionsButtonsUi();
        updateTrackSwitchUi();
        hideDubbingBannerAd();
        refreshSegmentsUi();
        bottomNav.setSelectedItemId(R.id.nav_studio);
    }

    private void handlePickedVideo(Uri uri) {
        try {
            getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (Exception ignored) {}

        resetStudio();
        pickedVideoUri = uri;
        isDemo = false;

        Cursor c = getContentResolver().query(uri, null, null, null, null);
        if (c != null) {
            try {
                if (c.moveToFirst()) {
                    int nameIdx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    int sizeIdx = c.getColumnIndex(OpenableColumns.SIZE);
                    if (nameIdx >= 0) pickedFileName = c.getString(nameIdx);
                    if (sizeIdx >= 0) pickedFileSize = c.getLong(sizeIdx);
                }
            } finally {
                c.close();
            }
        }
        if (pickedFileName == null || pickedFileName.isEmpty()) pickedFileName = "video.mp4";

        layoutEmptyVideo.setVisibility(View.GONE);
        layoutActiveVideo.setVisibility(View.VISIBLE);
        layoutTimelineCard.setVisibility(View.VISIBLE);
        updateDurationUi();
        loadCurrentTrackIntoExoPlayer(false);
        refreshSegmentsUi();
        showToast("info", "Analyzing video audio track...");

        // Read duration + extract WAV peaks in background immediately for UI waveform parity
        executor.execute(() -> {
            double dur = AudioTools.readVideoDurationSec(MainActivity.this, uri);
            String wavB64 = AudioTools.extractWavBase64FromVideo(MainActivity.this, uri, 90);
            float[] peaks = AudioTools.buildPeaksFromWavBase64(wavB64, 96);
            mainHandler.post(() -> {
                if (!uri.equals(pickedVideoUri)) return;
                if (dur > 0.5) videoDurationSec = dur;
                cachedExtractedWavB64 = wavB64;
                currentPeaks = peaks;
                updateDurationUi();
                showToast("success", (wavB64 != null && !wavB64.isEmpty())
                        ? "Video ready! Pick target language and tap Dub Video Now."
                        : "Video loaded. Paste or add script lines, then tap Dub Video Now.");
            });
        });
    }

    private void loadDemoVideo() {
        resetStudio();
        isDemo = true;
        pickedFileName = "studio_walkthrough_demo.mp4";
        videoDurationSec = 12.0;
        sourceLang = "en";
        currentPeaks = WaveformTimelineView.buildDemoPeaks();
        segments.clear();
        segments.addAll(Models.createDemoSegments());
        syncSpinnersFromState();

        layoutEmptyVideo.setVisibility(View.GONE);
        layoutActiveVideo.setVisibility(View.VISIBLE);
        layoutTimelineCard.setVisibility(View.VISIBLE);
        updateDurationUi();
        loadCurrentTrackIntoExoPlayer(false);
        refreshSegmentsUi();
        showToast("info", "Demo ready with 3 English lines. Tap Dub Video Now!");
    }

    private void loadRemoteVideoUrl(String rawUrl) {
        if (!rawUrl.startsWith("http://") && !rawUrl.startsWith("https://")) {
            showToast("error", "Enter a valid https:// video URL.");
            return;
        }
        showToast("info", "Loading video from URL...");
        executor.execute(() -> {
            try {
                ApiClient.ensureReachableBackend();
                File cached = ApiClient.downloadRemoteVideoToCache(MainActivity.this, rawUrl);
                Uri fileUri = Uri.fromFile(cached);
                String name = rawUrl.substring(rawUrl.lastIndexOf('/') + 1).split("\\?")[0];
                if (name.isEmpty()) name = "remote_video.mp4";
                final String finalName = name;
                double dur = AudioTools.readVideoDurationSec(MainActivity.this, fileUri);
                String wavB64 = AudioTools.extractWavBase64FromVideo(MainActivity.this, fileUri, 90);
                float[] peaks = AudioTools.buildPeaksFromWavBase64(wavB64, 96);

                mainHandler.post(() -> {
                    resetStudio();
                    pickedVideoUri = fileUri;
                    pickedFileName = finalName;
                    pickedFileSize = cached.length();
                    if (dur > 0.5) videoDurationSec = dur;
                    cachedExtractedWavB64 = wavB64;
                    currentPeaks = peaks;

                    layoutEmptyVideo.setVisibility(View.GONE);
                    layoutActiveVideo.setVisibility(View.VISIBLE);
                    layoutTimelineCard.setVisibility(View.VISIBLE);
                    updateDurationUi();
                    loadCurrentTrackIntoExoPlayer(false);
                    refreshSegmentsUi();
                    showToast("success", "URL video loaded! Tap Dub Video Now.");
                });
            } catch (Exception e) {
                mainHandler.post(() -> showToast("error", "URL load failed: " + e.getMessage()));
            }
        });
    }

    private void loadCurrentTrackIntoExoPlayer(boolean preservePosition) {
        if (exoPlayer == null) return;
        long prevPos = preservePosition ? Math.max(0L, exoPlayer.getCurrentPosition()) : 0L;
        boolean wasPlaying = preservePosition && exoPlayer.isPlaying();

        Uri targetUri = null;
        if (showDubbedTrack) {
            if (cachedDubbedMp4 != null && cachedDubbedMp4.exists() && cachedDubbedMp4.length() > 0) {
                targetUri = Uri.fromFile(cachedDubbedMp4);
            } else if (latestMux != null && latestMux.downloadUrl != null) {
                targetUri = Uri.parse(latestMux.downloadUrl);
            }
        } else if (isDemo) {
            targetUri = Uri.parse(ApiClient.resolveUrl("/api/sample-video"));
        } else if (pickedVideoUri != null) {
            targetUri = pickedVideoUri;
        }
        if (targetUri != null) {
            exoPlayer.setMediaItem(MediaItem.fromUri(targetUri));
            exoPlayer.setVolume(isMuted ? 0f : 1f);
            exoPlayer.setPlaybackSpeed(speedOptions[speedIndex]);
            exoPlayer.prepare();
            if (prevPos > 0L) exoPlayer.seekTo(prevPos);
            exoPlayer.setPlayWhenReady(wasPlaying);
        }
    }

    private void togglePlayPause() {
        if (exoPlayer == null) return;
        if (exoPlayer.isPlaying()) {
            exoPlayer.pause();
        } else {
            if (exoPlayer.getPlaybackState() == Player.STATE_ENDED) {
                exoPlayer.seekTo(0L);
            }
            exoPlayer.play();
        }
    }

    private void seekVideoToSec(double sec) {
        double clamped = Math.max(0.0, Math.min(Math.max(1.0, videoDurationSec), sec));
        if (exoPlayer != null) {
            exoPlayer.seekTo(Math.round(clamped * 1000.0));
        }
        syncPlaybackUi(clamped);
    }

    private double getExoCurrentSec() {
        if (exoPlayer == null) return 0.0;
        return Math.max(0.0, exoPlayer.getCurrentPosition() / 1000.0);
    }

    private void updateDurationUi() {
        String durStr = Models.formatTimecode(videoDurationSec);
        tvTotalDuration.setText(durStr);
        tvFileName.setText(pickedFileName + " · " + durStr
                + (pickedFileSize > 0 ? " · " + Models.formatFileSize(pickedFileSize) : ""));
        waveformTimeline.setTimelineData(currentPeaks, segments, videoDurationSec);
        double cur = getExoCurrentSec();
        tvTimelineReadout.setText(Models.formatTimecode(cur) + " / " + durStr);
    }

    private void startDubbingPipeline() {
        if (isBusy) return;
        if (!isDemo && pickedVideoUri == null) {
            showToast("error", "Pick a video or load the demo first.");
            return;
        }
        if (segments.isEmpty() && isDemo) {
            showToast("error", "Add or paste script lines before dubbing.");
            return;
        }

        isBusy = true;
        dubbingStartedAtMs = System.currentTimeMillis();
        btnDubNow.setEnabled(false);
        layoutProgress.setVisibility(View.VISIBLE);
        updateProgress(8, "Starting dubbing...");
        showDubbingBannerAd(); // Native AdMob Banner ONLY during dubbing!

        final List<Models.DubSegment> workingSegments = new ArrayList<>(segments);
        final double exoDurationSecFallback = Math.max(2.0, videoDurationSec);
        final String preExtractedWav = cachedExtractedWavB64;

        executor.execute(() -> {
            try {
                // Step 1: Upload user video if not demo
                if (!isDemo && uploadedVideoId == null && pickedVideoUri != null) {
                    updateProgress(14, "Uploading video...");
                    String ext = "mp4";
                    int dot = pickedFileName.lastIndexOf('.');
                    if (dot >= 0 && dot < pickedFileName.length() - 1) {
                        ext = pickedFileName.substring(dot + 1);
                    }
                    uploadedVideoId = ApiClient.uploadVideo(getContentResolver(), pickedVideoUri, ext, pickedFileSize);
                }

                // Step 1b: Extract audio locally and auto-transcribe if script is empty
                if (workingSegments.isEmpty() && pickedVideoUri != null) {
                    updateProgress(22, "Transcribing video speech...");
                    String wavB64 = (preExtractedWav != null && !preExtractedWav.isEmpty())
                            ? preExtractedWav
                            : AudioTools.extractWavBase64FromVideo(MainActivity.this, pickedVideoUri, 90);
                    JSONObject trans;
                    if (wavB64 != null && !wavB64.isEmpty()) {
                        trans = ApiClient.transcribeAudio(wavB64, "audio/wav", sourceLang, engineMode);
                    } else if (uploadedVideoId != null) {
                        trans = ApiClient.transcribeVideo(uploadedVideoId, sourceLang, engineMode);
                    } else {
                        throw new Exception("No audio track detected. Tap Paste or + Add Line to enter lines.");
                    }

                    String rawText = trans.optString("text", "").trim();
                    if (rawText.isEmpty()) {
                        String msg = trans.optString(
                                "message",
                                "Could not auto-detect speech. Tap Paste or + Add Line to enter lines."
                        );
                        throw new Exception(msg);
                    }

                    double dur = AudioTools.readVideoDurationSec(MainActivity.this, pickedVideoUri);
                    if (dur < 1.0) dur = exoDurationSecFallback;
                    final double resolvedDur = dur;
                    final List<Models.DubSegment> autoSegs = Models.splitTranscript(rawText, resolvedDur);
                    if (autoSegs.isEmpty()) {
                        throw new Exception("No spoken lines found. Tap Paste or + Add Line to add lines.");
                    }
                    workingSegments.addAll(autoSegs);
                    CountDownLatch latch = new CountDownLatch(1);
                    mainHandler.post(() -> {
                        videoDurationSec = resolvedDur;
                        segments.clear();
                        segments.addAll(autoSegs);
                        refreshSegmentsUi();
                        latch.countDown();
                    });
                    latch.await();
                }

                // Step 2: Translate all segments
                updateProgress(36, "Translating to " + Models.getLanguageLabel(targetLang) + "...");
                Map<String, String> translatedMap = ApiClient.translateSegments(workingSegments, sourceLang, targetLang, engineMode);
                for (Models.DubSegment seg : workingSegments) {
                    String t = translatedMap.get(seg.id);
                    seg.translatedText = (t != null && !t.trim().isEmpty()) ? t : seg.originalText;
                    seg.status = "pending";
                }
                mainHandler.post(() -> {
                    segmentAdapter.notifyDataSetChanged();
                    waveformTimeline.setTimelineData(currentPeaks, segments, videoDurationSec);
                });

                // Step 3: Synthesize dubbed voice lines
                List<Models.DubSegment> readyClips = new ArrayList<>();
                boolean usedGemini = false;
                boolean usedBackup = false;
                for (int i = 0; i < workingSegments.size(); i++) {
                    Models.DubSegment seg = workingSegments.get(i);
                    int pct = 42 + Math.round(((i + 1f) / Math.max(1, workingSegments.size())) * 34f);
                    updateProgress(pct, "Generating voice " + (i + 1) + "/" + workingSegments.size() + "...");
                    String text = seg.translatedText != null && !seg.translatedText.trim().isEmpty()
                            ? seg.translatedText : seg.originalText;
                    JSONObject tts = ApiClient.synthesizeTts(text, targetLang, selectedVoice, engineMode);
                    String b64 = tts.optString("audioBase64", "");
                    String eng = tts.optString("engine", "backup-tts");
                    if ("gemini".equals(eng)) usedGemini = true;
                    else usedBackup = true;
                    if (!b64.isEmpty()) {
                        seg.audioBase64 = b64;
                        seg.audioMimeType = tts.optString("mimeType", "audio/mpeg");
                        seg.audioEngine = eng;
                        seg.status = "ready";
                        readyClips.add(seg);
                    } else {
                        seg.status = "error";
                    }
                    mainHandler.post(() -> {
                        segmentAdapter.notifyDataSetChanged();
                        waveformTimeline.setTimelineData(currentPeaks, segments, videoDurationSec);
                    });
                }

                if (readyClips.isEmpty()) {
                    throw new Exception("No dubbed audio clips could be generated.");
                }

                // Step 4: Mux complete MP4 on server via FFmpeg
                updateProgress(82, "Building full MP4 video...");
                Models.MuxResult mux = ApiClient.muxVideo(
                        uploadedVideoId, isDemo, pickedFileName, targetLang, bgVolume, readyClips);

                // Step 5: Download dubbed MP4 locally in 4 MB Range chunks (avoids Cloud Run 32 MB HTTP 500!)
                updateProgress(91, "Caching dubbed MP4...");
                File mp4Dir = new File(getCacheDir(), "dubbed_mp4");
                if (!mp4Dir.exists()) //noinspection ResultOfMethodCallIgnored
                    mp4Dir.mkdirs();
                File localMp4 = new File(mp4Dir, "dub_" + mux.jobId + ".mp4");
                String cacheErrorMsg = null;
                boolean cachedReady = false;
                try {
                    ApiClient.downloadToFile(mux.downloadUrl, mux.jobId, mux.sizeBytes, localMp4, (pct, got, total) -> {
                        int mapped = 91 + Math.round((pct / 100f) * 8f);
                        updateProgress(mapped, "Preparing MP4 preview (" + pct + "%)...");
                    });
                    if (mux.sizeBytes <= 0 && localMp4.exists()) {
                        mux.sizeBytes = localMp4.length();
                    }
                    cachedReady = localMp4.exists() && localMp4.length() > 0;
                } catch (Exception dlErr) {
                    // Keep mux result + all dubbed audio clips so user never loses completed dubbing
                    cacheErrorMsg = dlErr.getMessage();
                    //noinspection ResultOfMethodCallIgnored
                    localMp4.delete();
                }

                latestMux = mux;
                clearCachedDubbedMp4();
                if (cachedReady) {
                    cachedDubbedMp4 = localMp4;
                }

                String engineLabel = (usedGemini && !usedBackup) ? "Gemini AI"
                        : (usedBackup && !usedGemini) ? "Backup Engine"
                        : "Auto (Gemini + Backup)";

                Models.DubHistoryItem rec = new Models.DubHistoryItem();
                rec.id = "job_" + System.currentTimeMillis();
                rec.fileName = pickedFileName;
                rec.sourceLang = sourceLang;
                rec.targetLang = targetLang;
                rec.voice = selectedVoice;
                rec.engineUsed = engineLabel;
                rec.durationSec = videoDurationSec;
                rec.segmentCount = workingSegments.size();
                rec.createdAt = new SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).format(new Date());
                for (Models.DubSegment s : workingSegments) {
                    Models.DubSegment c = new Models.DubSegment(s.id, s.start, s.end, s.originalText);
                    c.translatedText = s.translatedText;
                    rec.segments.add(c);
                }

                final boolean finalCachedReady = cachedReady;
                final String finalCacheErrorMsg = cacheErrorMsg;
                double elapsedSec = (System.currentTimeMillis() - dubbingStartedAtMs) / 1000.0;
                mainHandler.post(() -> {
                    historyItems.add(0, rec);
                    HistoryStore.save(MainActivity.this, historyItems);
                    isBusy = false;
                    btnDubNow.setEnabled(true);
                    btnDubNow.setVisibility(View.GONE);
                    layoutProgress.setVisibility(View.GONE);
                    layoutExportButtons.setVisibility(View.VISIBLE);
                    btnDownloadMp4.setText("⬇  Download MP4"
                            + (mux.sizeBytes > 0 ? " (" + Models.formatFileSize(mux.sizeBytes) + ")" : ""));
                    tvExportMeta.setText((finalCachedReady ? "Ready: " : "Tap Download MP4 to retry: ")
                            + mux.fileName
                            + (mux.sizeBytes > 0 ? " · " + Models.formatFileSize(mux.sizeBytes) : ""));
                    tvExportMeta.setVisibility(View.VISIBLE);

                    if (finalCachedReady) {
                        showDubbedTrack = true;
                        updateTrackSwitchUi();
                        loadCurrentTrackIntoExoPlayer(true);
                        showToast("success", String.format(Locale.US,
                                "Dubbed in %.1fs using %s. Ready to preview & download MP4!", elapsedSec, engineLabel));
                    } else {
                        showDubbedTrack = false;
                        updateTrackSwitchUi();
                        showToast("error", "Dubbed! Preview download interrupted ("
                                + (finalCacheErrorMsg == null ? "network error" : finalCacheErrorMsg)
                                + "). Tap Download MP4 to retry or export WAV/SRT.");
                    }
                    hideDubbingBannerAd();
                    refreshHistoryUi();
                    refreshSegmentsUi();
                });
            } catch (Exception e) {
                mainHandler.post(() -> {
                    isBusy = false;
                    btnDubNow.setEnabled(true);
                    layoutProgress.setVisibility(View.GONE);
                    hideDubbingBannerAd();
                    showToast("error", "Dubbing failed: " + e.getMessage());
                });
            }
        });
    }

    private void redubSingleSegment(Models.DubSegment seg, int position) {
        if (isBusy) return;
        seg.status = "pending";
        segmentAdapter.notifyItemChanged(position);
        showDubbingBannerAd();

        executor.execute(() -> {
            try {
                if (seg.translatedText == null || seg.translatedText.trim().isEmpty()) {
                    List<Models.DubSegment> one = new ArrayList<>();
                    one.add(seg);
                    Map<String, String> t = ApiClient.translateSegments(one, sourceLang, targetLang, engineMode);
                    seg.translatedText = t.getOrDefault(seg.id, seg.originalText);
                }
                JSONObject tts = ApiClient.synthesizeTts(seg.translatedText, targetLang, selectedVoice, engineMode);
                String b64 = tts.optString("audioBase64", "");
                seg.audioBase64 = b64;
                seg.audioMimeType = tts.optString("mimeType", "audio/mpeg");
                seg.audioEngine = tts.optString("engine", "backup-tts");
                seg.status = b64.isEmpty() ? "error" : "ready";
                mainHandler.post(() -> {
                    clearMuxOutput();
                    hideDubbingBannerAd();
                    segmentAdapter.notifyItemChanged(position);
                    waveformTimeline.setTimelineData(currentPeaks, segments, videoDurationSec);
                    showToast("info", "Line updated. Tap Dub Video Now to rebuild MP4.");
                });
            } catch (Exception e) {
                seg.status = "error";
                mainHandler.post(() -> {
                    hideDubbingBannerAd();
                    segmentAdapter.notifyItemChanged(position);
                    showToast("error", "Re-dub failed: " + e.getMessage());
                });
            }
        });
    }

    private void downloadDubbedMp4() {
        if (latestMux == null || latestMux.downloadUrl == null) {
            showToast("error", "Please dub the video first.");
            return;
        }
        showDownloadInterstitialIfReady(); // Native AdMob Interstitial ONLY on download!

        final String outName = (latestMux.fileName != null && !latestMux.fileName.trim().isEmpty())
                ? latestMux.fileName.trim()
                : ("dubsnap_" + targetLang + "_" + System.currentTimeMillis() + ".mp4");
        final String downloadUrl = latestMux.downloadUrl;
        final String jobId = latestMux.jobId;
        final long expectedSize = latestMux.sizeBytes;
        final File existingCache = cachedDubbedMp4;

        btnDownloadMp4.setEnabled(false);
        showToast("info", "Saving " + outName + " to Downloads...");

        executor.execute(() -> {
            try {
                File sourceFile = existingCache;
                if (sourceFile == null || !sourceFile.exists() || sourceFile.length() == 0) {
                    File mp4Dir = new File(getCacheDir(), "dubbed_mp4");
                    if (!mp4Dir.exists()) //noinspection ResultOfMethodCallIgnored
                        mp4Dir.mkdirs();
                    sourceFile = new File(mp4Dir, "dl_" + System.currentTimeMillis() + ".mp4");
                    ApiClient.downloadToFile(downloadUrl, jobId, expectedSize, sourceFile, (pct, got, total) ->
                            mainHandler.post(() -> btnDownloadMp4.setText("⬇  Downloading " + pct + "%...")));
                    cachedDubbedMp4 = sourceFile;
                }
                saveFileToDownloads(sourceFile, outName, "video/mp4");
                final long finalLen = sourceFile.length();
                mainHandler.post(() -> {
                    btnDownloadMp4.setEnabled(true);
                    btnDownloadMp4.setText("⬇  Download MP4 (" + Models.formatFileSize(finalLen) + ")");
                    tvExportMeta.setText("Ready: " + outName + " · " + Models.formatFileSize(finalLen));
                    showToast("success", "Saved MP4: " + outName + " (" + Models.formatFileSize(finalLen) + ") in Downloads.");
                });
            } catch (Exception e) {
                mainHandler.post(() -> {
                    btnDownloadMp4.setEnabled(true);
                    btnDownloadMp4.setText("⬇  Download MP4"
                            + (expectedSize > 0 ? " (" + Models.formatFileSize(expectedSize) + ")" : ""));
                    showToast("error", "Download failed: " + e.getMessage());
                });
            }
        });
    }

    private void exportSrtFile() {
        String srt = Models.generateSrt(segments);
        if (srt.isEmpty()) {
            showToast("error", "No subtitle lines to export.");
            return;
        }
        String fileName = "dubsnap_" + targetLang + "_" + System.currentTimeMillis() + ".srt";
        executor.execute(() -> saveBytesToDownloads(fileName, "text/plain", srt.getBytes(StandardCharsets.UTF_8)));
    }

    private void exportWavFile() {
        List<Models.DubSegment> ready = new ArrayList<>();
        for (Models.DubSegment s : segments) {
            if ("ready".equals(s.status) && s.audioBase64 != null && !s.audioBase64.isEmpty()) {
                ready.add(s);
            }
        }
        if (ready.isEmpty()) {
            showToast("error", "Dub the video first to export WAV audio.");
            return;
        }
        final double durSnapshot = Math.max(2.0, videoDurationSec);
        final Uri videoUri = pickedVideoUri;
        showToast("info", "Building dubbed WAV soundtrack...");
        executor.execute(() -> {
            try {
                double totalDur = AudioTools.readVideoDurationSec(MainActivity.this, videoUri);
                if (totalDur < 1.0) totalDur = durSnapshot;

                byte[] wav;
                try {
                    wav = AudioTools.mixSegmentsToWav(MainActivity.this, ready, totalDur);
                } catch (Exception localErr) {
                    wav = ApiClient.exportCombinedWav(totalDur, ready);
                }
                String name = "dubsnap_" + targetLang + "_" + System.currentTimeMillis() + ".wav";
                saveBytesToDownloads(name, "audio/wav", wav);
            } catch (Exception e) {
                mainHandler.post(() -> showToast("error", "WAV export failed: " + e.getMessage()));
            }
        });
    }

    private void saveFileToDownloads(File srcFile, String fileName, String mimeType) throws IOException {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentResolver resolver = getContentResolver();
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
            values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
            values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            values.put(MediaStore.Downloads.IS_PENDING, 1);
            Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) throw new IOException("Could not create file in Downloads.");
            try (InputStream in = new FileInputStream(srcFile);
                 OutputStream out = resolver.openOutputStream(uri)) {
                if (out == null) throw new IOException("Could not open Downloads stream.");
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) != -1) {
                    out.write(buf, 0, n);
                }
                out.flush();
            } catch (IOException | RuntimeException e) {
                resolver.delete(uri, null, null);
                throw e;
            }
            values.clear();
            values.put(MediaStore.Downloads.IS_PENDING, 0);
            resolver.update(uri, values, null, null);
        } else {
            File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
            if (!dir.exists()) //noinspection ResultOfMethodCallIgnored
                dir.mkdirs();
            File dest = new File(dir, fileName);
            try (InputStream in = new FileInputStream(srcFile);
                 FileOutputStream fos = new FileOutputStream(dest)) {
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) != -1) {
                    fos.write(buf, 0, n);
                }
                fos.flush();
            }
            MediaScannerConnection.scanFile(
                    getApplicationContext(),
                    new String[]{dest.getAbsolutePath()},
                    new String[]{mimeType},
                    null
            );
        }
    }

    private void saveBytesToDownloads(String fileName, String mimeType, byte[] bytes) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
                values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                values.put(MediaStore.Downloads.IS_PENDING, 1);
                Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) throw new IOException("Could not create Downloads item.");
                try (OutputStream out = resolver.openOutputStream(uri)) {
                    if (out == null) throw new IOException("Could not open Downloads stream.");
                    out.write(bytes);
                    out.flush();
                } catch (IOException | RuntimeException e) {
                    resolver.delete(uri, null, null);
                    throw e;
                }
                values.clear();
                values.put(MediaStore.Downloads.IS_PENDING, 0);
                resolver.update(uri, values, null, null);
            } else {
                File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                if (!dir.exists()) //noinspection ResultOfMethodCallIgnored
                    dir.mkdirs();
                File dest = new File(dir, fileName);
                try (FileOutputStream fos = new FileOutputStream(dest)) {
                    fos.write(bytes);
                    fos.flush();
                }
                MediaScannerConnection.scanFile(
                        getApplicationContext(),
                        new String[]{dest.getAbsolutePath()},
                        new String[]{mimeType},
                        null
                );
            }
            mainHandler.post(() -> showToast("success", "Saved " + fileName + " to Downloads."));
        } catch (Exception e) {
            mainHandler.post(() -> showToast("error", "Save failed: " + e.getMessage()));
        }
    }

    private void playBase64AudioClip(String base64, String mimeType) {
        if (base64 == null || base64.isEmpty()) return;
        stopClipPlayer();
        try {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            String ext = (mimeType != null && mimeType.contains("wav")) ? ".wav" : ".mp3";
            File tmp = new File(getCacheDir(), "preview_clip" + ext);
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(bytes);
            }
            clipPlayer = new MediaPlayer();
            clipPlayer.setDataSource(tmp.getAbsolutePath());
            clipPlayer.prepare();
            clipPlayer.start();
        } catch (Exception e) {
            showToast("error", "Could not play clip: " + e.getMessage());
        }
    }

    private void stopClipPlayer() {
        if (clipPlayer != null) {
            try { clipPlayer.stop(); } catch (Exception ignored) {}
            try { clipPlayer.release(); } catch (Exception ignored) {}
            clipPlayer = null;
        }
    }

    private void addBlankSegment() {
        double lastEnd = segments.isEmpty() ? 0 : segments.get(segments.size() - 1).end;
        segments.add(new Models.DubSegment("seg_" + System.currentTimeMillis(), lastEnd + 0.2, lastEnd + 3.2, ""));
        clearMuxOutput();
        refreshSegmentsUi();
    }

    private void swapLanguages() {
        if ("auto".equalsIgnoreCase(sourceLang)) {
            sourceLang = targetLang;
            targetLang = "en".equalsIgnoreCase(targetLang) ? "hi" : "en";
        } else {
            String prev = sourceLang;
            sourceLang = targetLang;
            targetLang = prev;
        }
        clearMuxOutput();
        syncSpinnersFromState();
        refreshSegmentsUi();
    }

    private void syncSpinnersFromState() {
        for (int i = 0; i < sourceLangList.size(); i++) {
            if (sourceLangList.get(i).code.equalsIgnoreCase(sourceLang)) {
                spinnerSourceLang.setSelection(i);
                break;
            }
        }
        for (int i = 0; i < Models.LANGUAGES.size(); i++) {
            if (Models.LANGUAGES.get(i).code.equalsIgnoreCase(targetLang)) {
                spinnerTargetLang.setSelection(i);
                break;
            }
        }
        languageAdapter.setSelectedCode(targetLang);
    }

    private void filterLanguages() {
        String q = etSearchLang.getText() == null ? "" : etSearchLang.getText().toString().trim().toLowerCase(Locale.US);
        filteredLanguages.clear();
        for (Models.LanguageOption l : Models.LANGUAGES) {
            boolean regionOk = "All".equals(selectedRegion) || l.region.equalsIgnoreCase(selectedRegion);
            boolean queryOk = q.isEmpty()
                    || l.label.toLowerCase(Locale.US).contains(q)
                    || l.nativeLabel.toLowerCase(Locale.US).contains(q)
                    || l.code.toLowerCase(Locale.US).contains(q);
            if (regionOk && queryOk) {
                filteredLanguages.add(l);
            }
        }
        languageAdapter.notifyDataSetChanged();
    }

    private void filterHistory() {
        String q = etSearchHistory.getText() == null ? "" : etSearchHistory.getText().toString().trim().toLowerCase(Locale.US);
        filteredHistory.clear();
        for (Models.DubHistoryItem item : historyItems) {
            if (q.isEmpty()
                    || (item.fileName != null && item.fileName.toLowerCase(Locale.US).contains(q))
                    || Models.getLanguageLabel(item.targetLang).toLowerCase(Locale.US).contains(q)
                    || (item.engineUsed != null && item.engineUsed.toLowerCase(Locale.US).contains(q))) {
                filteredHistory.add(item);
            }
        }
        historyAdapter.notifyDataSetChanged();
    }

    private void startPlaybackTicker() {
        playbackTicker = new Runnable() {
            @Override
            public void run() {
                if (exoPlayer != null && layoutActiveVideo.getVisibility() == View.VISIBLE) {
                    double sec = Math.max(0.0, exoPlayer.getCurrentPosition() / 1000.0);
                    if (!isUserScrubbing) {
                        syncPlaybackUi(sec);
                    }
                }
                if (isBusy && layoutProgress.getVisibility() == View.VISIBLE) {
                    double elapsed = (System.currentTimeMillis() - dubbingStartedAtMs) / 1000.0;
                    tvProgressMeta.setText(String.format(Locale.US, "%d%% · %.1fs", currentPct, elapsed));
                }
                mainHandler.postDelayed(this, 100);
            }
        };
        mainHandler.post(playbackTicker);
    }

    private void syncPlaybackUi(double sec) {
        double safeDur = Math.max(1.0, videoDurationSec);
        int seekProg = (int) Math.round(Math.max(0.0, Math.min(1.0, sec / safeDur)) * 1000.0);
        seekVideoTimeline.setProgress(seekProg);

        String curStr = Models.formatTimecode(sec);
        tvCurrentTime.setText(curStr);
        tvTimelineReadout.setText(curStr + " / " + Models.formatTimecode(safeDur));
        waveformTimeline.setCurrentTimeSec(sec);

        String foundCaption = "";
        String activeId = null;
        for (Models.DubSegment s : segments) {
            if (sec >= s.start && sec <= s.end) {
                activeId = s.id;
                foundCaption = (showDubbedTrack && s.translatedText != null && !s.translatedText.isEmpty())
                        ? s.translatedText : s.originalText;
                break;
            }
        }
        segmentAdapter.setActiveSegmentId(activeId);

        if (showCaptions && foundCaption != null && !foundCaption.isEmpty()) {
            tvCaptionOverlay.setText(foundCaption);
            tvCaptionOverlay.setVisibility(View.VISIBLE);
        } else {
            tvCaptionOverlay.setVisibility(View.GONE);
        }
    }

    private void updateProgress(int pct, String label) {
        currentPct = pct;
        mainHandler.post(() -> {
            progressBar.setProgress(pct);
            tvProgressLabel.setText(label);
            double elapsed = (System.currentTimeMillis() - dubbingStartedAtMs) / 1000.0;
            tvProgressMeta.setText(String.format(Locale.US, "%d%% · %.1fs", pct, elapsed));
        });
    }

    private void refreshSegmentsUi() {
        boolean hasVideo = isDemo || pickedVideoUri != null;
        boolean emptySegs = segments.isEmpty();
        layoutHowItWorks.setVisibility((emptySegs && !hasVideo) ? View.VISIBLE : View.GONE);
        layoutReadyTranscribe.setVisibility((emptySegs && hasVideo) ? View.VISIBLE : View.GONE);
        rvSegments.setVisibility(emptySegs ? View.GONE : View.VISIBLE);

        String engLabel = "backup".equals(engineMode) ? "Backup Engine"
                : "gemini".equals(engineMode) ? "Gemini AI" : "Auto (Gemini + Backup)";
        tvScriptMeta.setText(engLabel + " · " + segments.size()
                + (segments.size() == 1 ? " line · " : " lines · ")
                + Models.getLanguageLabel(targetLang));
        segmentAdapter.notifyDataSetChanged();
        waveformTimeline.setTimelineData(currentPeaks, segments, videoDurationSec);
    }

    private void refreshHistoryUi() {
        boolean hasAny = !historyItems.isEmpty();
        layoutEmptyHistory.setVisibility(hasAny ? View.GONE : View.VISIBLE);
        etSearchHistory.setVisibility(hasAny ? View.VISIBLE : View.GONE);
        filterHistory();
    }

    private void showToast(String type, String msg) {
        if (layoutToast == null || tvNoticeBanner == null) return;
        mainHandler.removeCallbacks(hideNoticeTask);
        tvNoticeBanner.setText(msg);

        if ("error".equals(type)) {
            layoutToast.setBackgroundResource(R.drawable.bg_toast_error);
            tvToastIcon.setText("!");
            tvToastIcon.setTextColor(0xFFE11D48);
            tvNoticeBanner.setTextColor(0xFF9F1239);
        } else if ("success".equals(type)) {
            layoutToast.setBackgroundResource(R.drawable.bg_toast_success);
            tvToastIcon.setText("✓");
            tvToastIcon.setTextColor(0xFF34D399);
            tvNoticeBanner.setTextColor(0xFFFFFFFF);
            mainHandler.postDelayed(hideNoticeTask, 6000);
        } else {
            layoutToast.setBackgroundResource(R.drawable.bg_toast_info);
            tvToastIcon.setText("ℹ");
            tvToastIcon.setTextColor(0xFF4F46E5);
            tvNoticeBanner.setTextColor(0xFF1E1B4B);
            mainHandler.postDelayed(hideNoticeTask, 6000);
        }
        layoutToast.setVisibility(View.VISIBLE);
    }

    private void hideToast() {
        mainHandler.removeCallbacks(hideNoticeTask);
        if (layoutToast != null) layoutToast.setVisibility(View.GONE);
    }

    private final Runnable hideNoticeTask = () -> {
        if (layoutToast != null) layoutToast.setVisibility(View.GONE);
    };

    private interface OnPos {
        void selected(int position);
    }

    private AdapterView.OnItemSelectedListener simpleSelect(OnPos cb) {
        return new AdapterView.OnItemSelectedListener() {
            @Override
            public void onItemSelected(AdapterView<?> parent, View view, int position, long id) {
                cb.selected(position);
            }

            @Override
            public void onNothingSelected(AdapterView<?> parent) {}
        };
    }

    private TextWatcher simpleTextWatcher(Runnable onChanged) {
        return new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {}
            @Override public void afterTextChanged(Editable s) { onChanged.run(); }
        };
    }

    @Override
    protected void onPause() {
        if (bannerAdView != null) bannerAdView.pause();
        if (exoPlayer != null) exoPlayer.pause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (bannerAdView != null) bannerAdView.resume();
    }

    @Override
    protected void onDestroy() {
        mainHandler.removeCallbacks(playbackTicker);
        mainHandler.removeCallbacks(hideNoticeTask);
        stopClipPlayer();
        if (bannerAdView != null) bannerAdView.destroy();
        if (exoPlayer != null) exoPlayer.release();
        executor.shutdownNow();
        super.onDestroy();
    }
}
