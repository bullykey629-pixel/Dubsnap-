package app.dubsnap.studio;

import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.media.MediaPlayer;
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
import android.widget.Toast;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.widget.NestedScrollView;
import androidx.media3.common.MediaItem;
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
import com.google.android.material.button.MaterialButtonToggleGroup;
import com.google.android.material.progressindicator.LinearProgressIndicator;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Pure Native Android Studio / Material 3 implementation of DubSnap.
 * ZERO WebView: uses native Media3 ExoPlayer, RecyclerView editors, DownloadManager,
 * SharedPreferences persistence, HttpURLConnection REST API client, and native Google AdMob SDK.
 */
public class MainActivity extends AppCompatActivity {

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    // Navigation views
    private NestedScrollView viewStudio;
    private LinearLayout viewHistory, viewLanguages;
    private BottomNavigationView bottomNav;

    // Controls
    private Spinner spinnerSourceLang, spinnerTargetLang, spinnerVoice;
    private TextView tvBgVolume, tvFileName, tvProgressLabel, tvScriptMeta;
    private TextView tvEmptySegments, tvEmptyHistory, tvCaptionOverlay, tvNoticeBanner;
    private SeekBar seekBgVolume;
    private MaterialButtonToggleGroup toggleEngine, toggleTrackMode;
    private MaterialButton btnTrackDubbed, btnDubNow, btnDownloadMp4;
    private MaterialButton btnMuteToggle, btnCaptionsToggle, btnSpeedToggle;
    private LinearLayout layoutEmptyVideo, layoutActiveVideo, layoutProgress, layoutExportButtons;
    private LinearProgressIndicator progressBar;

    // Native ExoPlayer & Audio Preview
    private PlayerView playerView;
    private ExoPlayer exoPlayer;
    private MediaPlayer clipPlayer;
    private Runnable captionTicker;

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
    private SegmentAdapter segmentAdapter;
    private HistoryAdapter historyAdapter;
    private LanguageAdapter languageAdapter;

    // Active Project State
    private String sourceLang = "auto";
    private String targetLang = "hi";
    private String selectedVoice = "Kore";
    private String engineMode = "auto";
    private double bgVolume = 0.10;
    private boolean isDemo = false;
    private boolean isBusy = false;
    private boolean showDubbedTrack = false;
    private boolean isMuted = false;
    private boolean showCaptions = true;
    private int speedIndex = 1;
    private final float[] speedOptions = new float[]{0.75f, 1.0f, 1.25f, 1.5f, 2.0f};
    private Uri pickedVideoUri = null;
    private String pickedFileName = "";
    private long pickedFileSize = 0L;
    private String uploadedVideoId = null;
    private Models.MuxResult latestMux = null;

    private ActivityResultLauncher<String[]> videoPickerLauncher;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        bindViews();
        initAdMob();
        initExoPlayer();
        initSpinners();
        initAdapters();
        initVideoPicker();
        wireEvents();

        historyItems.addAll(HistoryStore.load(this));
        refreshHistoryUi();
        refreshSegmentsUi();
        startCaptionTicker();

        executor.execute(() -> {
            ApiClient.ensureReachableBackend();
            try {
                JSONObject st = ApiClient.fetchStatus();
                if (st.optBoolean("geminiQuotaExhausted", false)) {
                    mainHandler.post(() -> showNotice("Gemini limit active — Auto Backup Engine ready."));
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
        toggleEngine = findViewById(R.id.toggleEngine);

        layoutEmptyVideo = findViewById(R.id.layoutEmptyVideo);
        layoutActiveVideo = findViewById(R.id.layoutActiveVideo);
        tvFileName = findViewById(R.id.tvFileName);
        playerView = findViewById(R.id.playerView);
        tvCaptionOverlay = findViewById(R.id.tvCaptionOverlay);
        toggleTrackMode = findViewById(R.id.toggleTrackMode);
        btnTrackDubbed = findViewById(R.id.btnTrackDubbed);

        layoutProgress = findViewById(R.id.layoutProgress);
        tvProgressLabel = findViewById(R.id.tvProgressLabel);
        progressBar = findViewById(R.id.progressBar);
        btnDubNow = findViewById(R.id.btnDubNow);
        layoutExportButtons = findViewById(R.id.layoutExportButtons);
        btnDownloadMp4 = findViewById(R.id.btnDownloadMp4);
        btnMuteToggle = findViewById(R.id.btnMuteToggle);
        btnCaptionsToggle = findViewById(R.id.btnCaptionsToggle);
        btnSpeedToggle = findViewById(R.id.btnSpeedToggle);

        tvScriptMeta = findViewById(R.id.tvScriptMeta);
        tvEmptySegments = findViewById(R.id.tvEmptySegments);
        tvEmptyHistory = findViewById(R.id.tvEmptyHistory);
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
        spinnerTargetLang.setSelection(0); // Hindi default

        ArrayAdapter<Models.VoiceOption> voiceAdapter = new ArrayAdapter<>(
                this, android.R.layout.simple_spinner_dropdown_item, Models.VOICES);
        spinnerVoice.setAdapter(voiceAdapter);
    }

    private void initAdapters() {
        RecyclerView rvSegments = findViewById(R.id.rvSegments);
        rvSegments.setLayoutManager(new LinearLayoutManager(this));
        segmentAdapter = new SegmentAdapter(segments, new SegmentAdapter.Listener() {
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
                    latestMux = null;
                    refreshSegmentsUi();
                }
            }
        });
        rvSegments.setAdapter(segmentAdapter);

        RecyclerView rvHistory = findViewById(R.id.rvHistory);
        rvHistory.setLayoutManager(new LinearLayoutManager(this));
        historyAdapter = new HistoryAdapter(historyItems, new HistoryAdapter.Listener() {
            @Override
            public void onReopen(Models.DubHistoryItem item) {
                sourceLang = item.sourceLang;
                targetLang = item.targetLang;
                selectedVoice = item.voice;
                pickedFileName = item.fileName;
                segments.clear();
                for (Models.DubSegment s : item.segments) {
                    Models.DubSegment copy = new Models.DubSegment(s.id, s.start, s.end, s.originalText);
                    copy.translatedText = s.translatedText;
                    segments.add(copy);
                }
                syncSpinnersFromState();
                refreshSegmentsUi();
                bottomNav.setSelectedItemId(R.id.nav_studio);
                toast("Loaded script for " + item.fileName);
            }

            @Override
            public void onDelete(int position) {
                if (position >= 0 && position < historyItems.size()) {
                    historyItems.remove(position);
                    HistoryStore.save(MainActivity.this, historyItems);
                    refreshHistoryUi();
                }
            }
        });
        rvHistory.setAdapter(historyAdapter);

        RecyclerView rvLanguages = findViewById(R.id.rvLanguages);
        rvLanguages.setLayoutManager(new LinearLayoutManager(this));
        languageAdapter = new LanguageAdapter(filteredLanguages, option -> {
            targetLang = option.code;
            latestMux = null;
            languageAdapter.setSelectedCode(targetLang);
            syncSpinnersFromState();
            refreshSegmentsUi();
            bottomNav.setSelectedItemId(R.id.nav_studio);
            toast("Target set to " + option.displayName());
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
        findViewById(R.id.btnPasteUrl).setOnClickListener(v -> showPasteUrlDialog());
        findViewById(R.id.tvReplaceVideo).setOnClickListener(v -> videoPickerLauncher.launch(new String[]{"video/*"}));
        findViewById(R.id.btnLoadDemo).setOnClickListener(v -> loadDemoVideo());
        findViewById(R.id.btnSwapLangs).setOnClickListener(v -> swapLanguages());
        findViewById(R.id.btnPasteScript).setOnClickListener(v -> showPasteScriptDialog());
        findViewById(R.id.btnAddLine).setOnClickListener(v -> addBlankSegment());
        btnDubNow.setOnClickListener(v -> startDubbingPipeline());
        btnDownloadMp4.setOnClickListener(v -> downloadDubbedMp4());
        findViewById(R.id.btnExportWav).setOnClickListener(v -> exportWavFile());
        findViewById(R.id.btnExportSrt).setOnClickListener(v -> exportSrtFile());

        btnMuteToggle.setOnClickListener(v -> {
            isMuted = !isMuted;
            if (exoPlayer != null) exoPlayer.setVolume(isMuted ? 0f : 1f);
            btnMuteToggle.setText(isMuted ? "Muted" : "Sound On");
        });

        btnCaptionsToggle.setOnClickListener(v -> {
            showCaptions = !showCaptions;
            btnCaptionsToggle.setText(showCaptions ? "Captions On" : "Captions Off");
            if (!showCaptions) tvCaptionOverlay.setVisibility(View.GONE);
        });

        btnSpeedToggle.setOnClickListener(v -> {
            speedIndex = (speedIndex + 1) % speedOptions.length;
            float spd = speedOptions[speedIndex];
            if (exoPlayer != null) exoPlayer.setPlaybackSpeed(spd);
            btnSpeedToggle.setText((spd == (int) spd ? String.valueOf((int) spd) : String.valueOf(spd)) + "x");
        });

        spinnerSourceLang.setOnItemSelectedListener(simpleSelect(pos -> sourceLang = sourceLangList.get(pos).code));
        spinnerTargetLang.setOnItemSelectedListener(simpleSelect(pos -> {
            targetLang = Models.LANGUAGES.get(pos).code;
            languageAdapter.setSelectedCode(targetLang);
            latestMux = null;
            refreshSegmentsUi();
        }));
        spinnerVoice.setOnItemSelectedListener(simpleSelect(pos -> selectedVoice = Models.VOICES.get(pos).id));

        seekBgVolume.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar sb, int progress, boolean fromUser) {
                bgVolume = progress / 100.0;
                tvBgVolume.setText("BG " + progress + "%");
            }

            @Override public void onStartTrackingTouch(SeekBar sb) {}
            @Override public void onStopTrackingTouch(SeekBar sb) {}
        });

        toggleEngine.addOnButtonCheckedListener((group, checkedId, isChecked) -> {
            if (!isChecked) return;
            if (checkedId == R.id.btnEngineGemini) engineMode = "gemini";
            else if (checkedId == R.id.btnEngineBackup) engineMode = "backup";
            else engineMode = "auto";
            refreshSegmentsUi();
        });

        toggleTrackMode.addOnButtonCheckedListener((group, checkedId, isChecked) -> {
            if (!isChecked) return;
            showDubbedTrack = checkedId == R.id.btnTrackDubbed;
            loadCurrentTrackIntoExoPlayer();
        });

        EditText etSearch = findViewById(R.id.etSearchLang);
        etSearch.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int st, int c, int a) {}
            @Override public void onTextChanged(CharSequence s, int st, int b, int c) {}
            @Override
            public void afterTextChanged(Editable s) {
                String q = s == null ? "" : s.toString().trim().toLowerCase(Locale.US);
                filteredLanguages.clear();
                for (Models.LanguageOption l : Models.LANGUAGES) {
                    if (q.isEmpty()
                            || l.label.toLowerCase(Locale.US).contains(q)
                            || l.nativeLabel.toLowerCase(Locale.US).contains(q)
                            || l.region.toLowerCase(Locale.US).contains(q)) {
                        filteredLanguages.add(l);
                    }
                }
                languageAdapter.notifyDataSetChanged();
            }
        });

        bottomNav.setOnItemSelectedListener(item -> {
            int id = item.getItemId();
            viewStudio.setVisibility(id == R.id.nav_studio ? View.VISIBLE : View.GONE);
            viewHistory.setVisibility(id == R.id.nav_history ? View.VISIBLE : View.GONE);
            viewLanguages.setVisibility(id == R.id.nav_languages ? View.VISIBLE : View.GONE);
            return true;
        });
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
        isDemo = false;
        latestMux = null;
        showDubbedTrack = false;
        isMuted = false;
        showCaptions = true;
        speedIndex = 1;
        segments.clear();
        layoutEmptyVideo.setVisibility(View.VISIBLE);
        layoutActiveVideo.setVisibility(View.GONE);
        layoutExportButtons.setVisibility(View.GONE);
        btnDubNow.setText("Dub Video Now");
        btnMuteToggle.setText("Sound On");
        btnCaptionsToggle.setText("Captions On");
        btnSpeedToggle.setText("1x");
        btnTrackDubbed.setEnabled(false);
        toggleTrackMode.check(R.id.btnTrackOriginal);
        hideDubbingBannerAd();
        refreshSegmentsUi();
        bottomNav.setSelectedItemId(R.id.nav_studio);
    }

    private void handlePickedVideo(Uri uri) {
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

        tvFileName.setText(pickedFileName + (pickedFileSize > 0 ? " · " + Models.formatFileSize(pickedFileSize) : ""));
        layoutEmptyVideo.setVisibility(View.GONE);
        layoutActiveVideo.setVisibility(View.VISIBLE);
        loadCurrentTrackIntoExoPlayer();
        toast("Video loaded! Tap Dub Video Now to auto-transcribe & dub.");
    }

    private void loadDemoVideo() {
        resetStudio();
        isDemo = true;
        pickedFileName = "studio_walkthrough_demo.mp4";
        sourceLang = "en";
        segments.clear();
        segments.addAll(Models.createDemoSegments());
        syncSpinnersFromState();

        tvFileName.setText(pickedFileName + " · 00:12.0");
        layoutEmptyVideo.setVisibility(View.GONE);
        layoutActiveVideo.setVisibility(View.VISIBLE);
        loadCurrentTrackIntoExoPlayer();
        refreshSegmentsUi();
        toast("Demo ready! Tap Dub Video Now.");
    }

    private void loadCurrentTrackIntoExoPlayer() {
        if (exoPlayer == null) return;
        Uri targetUri = null;
        if (showDubbedTrack && latestMux != null && latestMux.downloadUrl != null) {
            targetUri = Uri.parse(latestMux.downloadUrl);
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
        }
    }

    private void startDubbingPipeline() {
        if (isBusy) return;
        if (!isDemo && pickedVideoUri == null) {
            toast("Pick a video or load the demo first.");
            return;
        }
        if (segments.isEmpty() && isDemo) {
            toast("Add or paste script lines before dubbing.");
            return;
        }

        isBusy = true;
        btnDubNow.setEnabled(false);
        layoutProgress.setVisibility(View.VISIBLE);
        progressBar.setProgress(10);
        tvProgressLabel.setText("Starting dubbing...");
        showDubbingBannerAd(); // Native AdMob Banner ONLY during dubbing!

        final List<Models.DubSegment> workingSegments = new ArrayList<>(segments);

        executor.execute(() -> {
            try {
                // Step 1: Upload user video if not demo
                if (!isDemo && uploadedVideoId == null && pickedVideoUri != null) {
                    updateProgress(16, "Uploading video...");
                    String ext = "mp4";
                    int dot = pickedFileName.lastIndexOf('.');
                    if (dot >= 0 && dot < pickedFileName.length() - 1) {
                        ext = pickedFileName.substring(dot + 1);
                    }
                    uploadedVideoId = ApiClient.uploadVideo(getContentResolver(), pickedVideoUri, ext, pickedFileSize);
                }

                // Step 1b: Auto-transcribe if user picked a video without typing script lines
                if (workingSegments.isEmpty() && uploadedVideoId != null) {
                    updateProgress(26, "Transcribing video speech...");
                    JSONObject trans = ApiClient.transcribeVideo(uploadedVideoId, sourceLang, engineMode);
                    String rawText = trans.optString("text", "").trim();
                    if (rawText.isEmpty()) {
                        String msg = trans.optString(
                                "message",
                                "Could not auto-detect speech. Tap Paste or + Line to enter script lines."
                        );
                        throw new Exception(msg);
                    }
                    double dur = 12.0;
                    long exoDurMs = exoPlayer != null ? exoPlayer.getDuration() : -1L;
                    if (exoDurMs > 1000L) dur = exoDurMs / 1000.0;
                    final double safeDur = dur;
                    final List<Models.DubSegment> autoSegs = Models.splitTranscript(rawText, safeDur);
                    if (autoSegs.isEmpty()) {
                        throw new Exception("No spoken lines found. Tap Paste or + Line to add lines.");
                    }
                    workingSegments.addAll(autoSegs);
                    CountDownLatch latch = new CountDownLatch(1);
                    mainHandler.post(() -> {
                        segments.clear();
                        segments.addAll(autoSegs);
                        refreshSegmentsUi();
                        latch.countDown();
                    });
                    latch.await();
                }

                // Step 2: Translate all segments
                updateProgress(38, "Translating to " + Models.getLanguageLabel(targetLang) + "...");
                Map<String, String> translatedMap = ApiClient.translateSegments(workingSegments, sourceLang, targetLang, engineMode);
                for (Models.DubSegment seg : workingSegments) {
                    String t = translatedMap.get(seg.id);
                    seg.translatedText = (t != null && !t.trim().isEmpty()) ? t : seg.originalText;
                    seg.status = "pending";
                }
                mainHandler.post(segmentAdapter::notifyDataSetChanged);

                // Step 3: Synthesize dubbed voice lines
                List<Models.DubSegment> readyClips = new ArrayList<>();
                for (int i = 0; i < workingSegments.size(); i++) {
                    Models.DubSegment seg = workingSegments.get(i);
                    int pct = 45 + Math.round(((i + 1f) / Math.max(1, workingSegments.size())) * 35f);
                    updateProgress(pct, "Generating voice " + (i + 1) + "/" + workingSegments.size() + "...");
                    String text = seg.translatedText != null && !seg.translatedText.trim().isEmpty()
                            ? seg.translatedText : seg.originalText;
                    JSONObject tts = ApiClient.synthesizeTts(text, targetLang, selectedVoice, engineMode);
                    String b64 = tts.optString("audioBase64", "");
                    if (!b64.isEmpty()) {
                        seg.audioBase64 = b64;
                        seg.audioMimeType = tts.optString("mimeType", "audio/mpeg");
                        seg.status = "ready";
                        readyClips.add(seg);
                    } else {
                        seg.status = "error";
                    }
                    mainHandler.post(() -> segmentAdapter.notifyDataSetChanged());
                }

                if (readyClips.isEmpty()) {
                    throw new Exception("No dubbed audio clips could be generated.");
                }

                // Step 4: Mux complete MP4 on server via FFmpeg
                updateProgress(88, "Building full MP4 video...");
                Models.MuxResult mux = ApiClient.muxVideo(
                        uploadedVideoId, isDemo, pickedFileName, targetLang, bgVolume, readyClips);
                latestMux = mux;

                // Prepare project history record
                Models.DubHistoryItem rec = new Models.DubHistoryItem();
                rec.id = "job_" + System.currentTimeMillis();
                rec.fileName = pickedFileName;
                rec.sourceLang = sourceLang;
                rec.targetLang = targetLang;
                rec.voice = selectedVoice;
                rec.engineUsed = engineMode.toUpperCase(Locale.US);
                rec.segmentCount = workingSegments.size();
                rec.createdAt = new SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).format(new Date());
                for (Models.DubSegment s : workingSegments) {
                    Models.DubSegment c = new Models.DubSegment(s.id, s.start, s.end, s.originalText);
                    c.translatedText = s.translatedText;
                    rec.segments.add(c);
                }

                mainHandler.post(() -> {
                    historyItems.add(0, rec);
                    HistoryStore.save(MainActivity.this, historyItems);
                    isBusy = false;
                    btnDubNow.setEnabled(true);
                    btnDubNow.setText("Re-dub Video");
                    layoutProgress.setVisibility(View.GONE);
                    layoutExportButtons.setVisibility(View.VISIBLE);
                    btnDownloadMp4.setText("Download MP4"
                            + (mux.sizeBytes > 0 ? " (" + Models.formatFileSize(mux.sizeBytes) + ")" : ""));
                    btnTrackDubbed.setEnabled(true);
                    showDubbedTrack = true;
                    toggleTrackMode.check(R.id.btnTrackDubbed);
                    loadCurrentTrackIntoExoPlayer();
                    hideDubbingBannerAd();
                    refreshHistoryUi();
                    refreshSegmentsUi();
                    toast("Dubbed & ready! Play preview or tap Download MP4.");
                });
            } catch (Exception e) {
                mainHandler.post(() -> {
                    isBusy = false;
                    btnDubNow.setEnabled(true);
                    layoutProgress.setVisibility(View.GONE);
                    hideDubbingBannerAd();
                    toast("Dubbing failed: " + e.getMessage());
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
                seg.status = b64.isEmpty() ? "error" : "ready";
                latestMux = null;
                mainHandler.post(() -> {
                    hideDubbingBannerAd();
                    segmentAdapter.notifyItemChanged(position);
                    toast("Line updated. Tap Re-dub Video to rebuild MP4.");
                });
            } catch (Exception e) {
                seg.status = "error";
                mainHandler.post(() -> {
                    hideDubbingBannerAd();
                    segmentAdapter.notifyItemChanged(position);
                    toast("Re-dub failed: " + e.getMessage());
                });
            }
        });
    }

    private void downloadDubbedMp4() {
        if (latestMux == null || latestMux.downloadUrl == null) {
            toast("Please dub the video first.");
            return;
        }
        showDownloadInterstitialIfReady(); // Native AdMob Interstitial ONLY on download!
        try {
            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(latestMux.downloadUrl));
            req.setMimeType("video/mp4");
            req.setTitle(latestMux.fileName);
            req.setDescription("Downloading dubbed MP4 from DubSnap");
            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, latestMux.fileName);

            DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            if (dm != null) {
                dm.enqueue(req);
                toast("Downloading " + latestMux.fileName + " to Downloads...");
            }
        } catch (Exception e) {
            toast("Download failed: " + e.getMessage());
        }
    }

    private void exportSrtFile() {
        String srt = Models.generateSrt(segments);
        if (srt.isEmpty()) {
            toast("No subtitle lines to export.");
            return;
        }
        String fileName = "dubsnap_" + targetLang + "_" + System.currentTimeMillis() + ".srt";
        saveBytesToDownloads(fileName, "text/plain", srt.getBytes(StandardCharsets.UTF_8));
    }

    private void exportWavFile() {
        List<Models.DubSegment> ready = new ArrayList<>();
        for (Models.DubSegment s : segments) {
            if ("ready".equals(s.status) && s.audioBase64 != null && !s.audioBase64.isEmpty()) {
                ready.add(s);
            }
        }
        if (ready.isEmpty()) {
            toast("Dub the video first to export WAV audio.");
            return;
        }
        double dur = 12.0;
        if (exoPlayer != null && exoPlayer.getDuration() > 1000L) {
            dur = exoPlayer.getDuration() / 1000.0;
        }
        final double totalDur = dur;
        showNotice("Building dubbed WAV soundtrack...");
        executor.execute(() -> {
            try {
                byte[] wav = ApiClient.exportCombinedWav(totalDur, ready);
                String name = "dubsnap_" + targetLang + "_" + System.currentTimeMillis() + ".wav";
                mainHandler.post(() -> saveBytesToDownloads(name, "audio/wav", wav));
            } catch (Exception e) {
                mainHandler.post(() -> toast("WAV export failed: " + e.getMessage()));
            }
        });
    }

    private void saveBytesToDownloads(String fileName, String mimeType, byte[] bytes) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
                values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri != null) {
                    try (OutputStream out = resolver.openOutputStream(uri)) {
                        if (out != null) out.write(bytes);
                    }
                }
            } else {
                File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                if (!dir.exists()) dir.mkdirs();
                try (FileOutputStream fos = new FileOutputStream(new File(dir, fileName))) {
                    fos.write(bytes);
                }
            }
            toast("Saved " + fileName + " to Downloads");
        } catch (Exception e) {
            toast("Save failed: " + e.getMessage());
        }
    }

    private void showPasteUrlDialog() {
        EditText input = new EditText(this);
        input.setHint("https://example.com/video.mp4");
        input.setSingleLine(true);
        input.setPadding(36, 24, 36, 24);
        new AlertDialog.Builder(this)
                .setTitle("Load Video from URL")
                .setView(input)
                .setPositiveButton("Load Video", (d, w) -> {
                    String rawUrl = input.getText() == null ? "" : input.getText().toString().trim();
                    if (!rawUrl.startsWith("http://") && !rawUrl.startsWith("https://")) {
                        toast("Enter a valid https:// video URL.");
                        return;
                    }
                    showNotice("Loading video from URL...");
                    executor.execute(() -> {
                        try {
                            ApiClient.ensureReachableBackend();
                            File cached = ApiClient.downloadRemoteVideoToCache(MainActivity.this, rawUrl);
                            Uri fileUri = Uri.fromFile(cached);
                            String name = rawUrl.substring(rawUrl.lastIndexOf('/') + 1).split("\\?")[0];
                            if (name.isEmpty()) name = "remote_video.mp4";
                            final String finalName = name;
                            mainHandler.post(() -> {
                                resetStudio();
                                pickedVideoUri = fileUri;
                                pickedFileName = finalName;
                                pickedFileSize = cached.length();
                                tvFileName.setText(finalName + " · " + Models.formatFileSize(pickedFileSize));
                                layoutEmptyVideo.setVisibility(View.GONE);
                                layoutActiveVideo.setVisibility(View.VISIBLE);
                                loadCurrentTrackIntoExoPlayer();
                                showNotice("Video loaded! Tap Dub Video Now.");
                            });
                        } catch (Exception e) {
                            mainHandler.post(() -> toast("URL load failed: " + e.getMessage()));
                        }
                    });
                })
                .setNegativeButton("Cancel", null)
                .show();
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
            toast("Could not play clip: " + e.getMessage());
        }
    }

    private void stopClipPlayer() {
        if (clipPlayer != null) {
            try { clipPlayer.stop(); } catch (Exception ignored) {}
            try { clipPlayer.release(); } catch (Exception ignored) {}
            clipPlayer = null;
        }
    }

    private void showPasteScriptDialog() {
        EditText input = new EditText(this);
        input.setHint("Paste script lines (one sentence per line)...");
        input.setMinLines(4);
        input.setPadding(36, 24, 36, 24);
        new AlertDialog.Builder(this)
                .setTitle("Paste Script")
                .setView(input)
                .setPositiveButton("Split Lines", (d, w) -> {
                    String raw = input.getText() == null ? "" : input.getText().toString();
                    double dur = (exoPlayer != null && exoPlayer.getDuration() > 1000)
                            ? exoPlayer.getDuration() / 1000.0 : 12.0;
                    List<Models.DubSegment> parsed = Models.splitTranscript(raw, dur);
                    if (!parsed.isEmpty()) {
                        segments.clear();
                        segments.addAll(parsed);
                        latestMux = null;
                        refreshSegmentsUi();
                        toast("Created " + parsed.size() + " timed lines.");
                    }
                })
                .setNegativeButton("Cancel", null)
                .show();
    }

    private void addBlankSegment() {
        double lastEnd = segments.isEmpty() ? 0 : segments.get(segments.size() - 1).end;
        segments.add(new Models.DubSegment("seg_" + System.currentTimeMillis(), lastEnd + 0.2, lastEnd + 3.2, ""));
        latestMux = null;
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
        latestMux = null;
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

    private void startCaptionTicker() {
        captionTicker = new Runnable() {
            @Override
            public void run() {
            if (exoPlayer != null && layoutActiveVideo.getVisibility() == View.VISIBLE) {
                double sec = Math.max(0, exoPlayer.getCurrentPosition() / 1000.0);
                    String found = "";
                    for (Models.DubSegment s : segments) {
                        if (sec >= s.start && sec <= s.end) {
                            found = (showDubbedTrack && s.translatedText != null && !s.translatedText.isEmpty())
                                    ? s.translatedText : s.originalText;
                            break;
                        }
                    }
                    if (showCaptions && !found.isEmpty()) {
                        tvCaptionOverlay.setText(found);
                        tvCaptionOverlay.setVisibility(View.VISIBLE);
                    } else {
                        tvCaptionOverlay.setVisibility(View.GONE);
                    }
                }
                mainHandler.postDelayed(this, 200);
            }
        };
        mainHandler.post(captionTicker);
    }

    private void updateProgress(int pct, String label) {
        mainHandler.post(() -> {
            progressBar.setProgress(pct);
            tvProgressLabel.setText(label);
        });
    }

    private void refreshSegmentsUi() {
        tvEmptySegments.setVisibility(segments.isEmpty() ? View.VISIBLE : View.GONE);
        tvScriptMeta.setText(segments.size() + " lines · "
                + Models.getLanguageLabel(targetLang) + " · " + engineMode.toUpperCase(Locale.US));
        segmentAdapter.notifyDataSetChanged();
    }

    private void refreshHistoryUi() {
        tvEmptyHistory.setVisibility(historyItems.isEmpty() ? View.VISIBLE : View.GONE);
        historyAdapter.notifyDataSetChanged();
    }

    private void showNotice(String msg) {
        if (tvNoticeBanner == null) return;
        tvNoticeBanner.setText(msg);
        tvNoticeBanner.setVisibility(View.VISIBLE);
        mainHandler.removeCallbacks(hideNoticeTask);
        mainHandler.postDelayed(hideNoticeTask, 5000);
    }

    private final Runnable hideNoticeTask = () -> {
        if (tvNoticeBanner != null) tvNoticeBanner.setVisibility(View.GONE);
    };

    private void toast(String msg) {
        showNotice(msg);
        Toast.makeText(this, msg, Toast.LENGTH_SHORT).show();
    }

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
        mainHandler.removeCallbacks(captionTicker);
        stopClipPlayer();
        if (bannerAdView != null) bannerAdView.destroy();
        if (exoPlayer != null) exoPlayer.release();
        executor.shutdownNow();
        super.onDestroy();
    }
}
