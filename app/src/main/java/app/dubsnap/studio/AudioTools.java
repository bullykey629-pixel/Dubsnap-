package app.dubsnap.studio;

import android.content.Context;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.util.Base64;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.List;

/**
 * Pure Android SDK audio helpers (MediaExtractor + MediaCodec + MediaMetadataRetriever):
 * 1) Extracts 8 kHz mono 16-bit PCM WAV from a picked/URL video for Gemini transcription.
 * 2) Decodes WAV/MP3 TTS segments and mixes them locally into a 24 kHz mono WAV soundtrack.
 */
public class AudioTools {

    public static double readVideoDurationSec(Context ctx, Uri videoUri) {
        if (ctx == null || videoUri == null) return 0.0;
        MediaMetadataRetriever retriever = new MediaMetadataRetriever();
        try {
            retriever.setDataSource(ctx, videoUri);
            String durStr = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
            if (durStr != null) {
                long ms = Long.parseLong(durStr.trim());
                if (ms > 0) return ms / 1000.0;
            }
        } catch (Exception ignored) {
            // Fallback to ExoPlayer duration
        } finally {
            try {
                retriever.release();
            } catch (Exception ignored) {}
        }
        return 0.0;
    }

    /**
     * Decodes the audio track of a video URI into an 8 kHz mono 16-bit PCM WAV Base64 string.
     * Returns null if the video has no audio track or cannot be decoded.
     */
    public static String extractWavBase64FromVideo(Context ctx, Uri videoUri, int maxSeconds) {
        if (ctx == null || videoUri == null) return null;
        final int targetRate = 8000;
        final int maxTargetSamples = Math.max(8000, maxSeconds * targetRate);
        MediaExtractor extractor = new MediaExtractor();
        MediaCodec codec = null;
        try {
            extractor.setDataSource(ctx, videoUri, null);
            int audioTrackIndex = -1;
            MediaFormat audioFormat = null;
            for (int i = 0; i < extractor.getTrackCount(); i++) {
                MediaFormat fmt = extractor.getTrackFormat(i);
                String mime = fmt.getString(MediaFormat.KEY_MIME);
                if (mime != null && mime.startsWith("audio/")) {
                    audioTrackIndex = i;
                    audioFormat = fmt;
                    break;
                }
            }
            if (audioTrackIndex < 0 || audioFormat == null) {
                return null;
            }

            extractor.selectTrack(audioTrackIndex);
            String mime = audioFormat.getString(MediaFormat.KEY_MIME);
            int sampleRate = audioFormat.containsKey(MediaFormat.KEY_SAMPLE_RATE)
                    ? audioFormat.getInteger(MediaFormat.KEY_SAMPLE_RATE) : 44100;
            int channelCount = audioFormat.containsKey(MediaFormat.KEY_CHANNEL_COUNT)
                    ? audioFormat.getInteger(MediaFormat.KEY_CHANNEL_COUNT) : 1;

            codec = MediaCodec.createDecoderByType(mime);
            codec.configure(audioFormat, null, null, 0);
            codec.start();

            ByteArrayOutputStream monoPcm = new ByteArrayOutputStream();
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            boolean sawInputEos = false;
            boolean sawOutputEos = false;

            double srcCursor = 0.0;
            long maxUs = maxSeconds * 1_000_000L;

            while (!sawOutputEos && monoPcm.size() < maxTargetSamples * 2) {
                if (!sawInputEos) {
                    int inIdx = codec.dequeueInputBuffer(10000);
                    if (inIdx >= 0) {
                        ByteBuffer inBuf = codec.getInputBuffer(inIdx);
                        if (inBuf != null) {
                            int sampleSize = extractor.readSampleData(inBuf, 0);
                            long ptsUs = extractor.getSampleTime();
                            if (sampleSize < 0 || (maxUs > 0 && ptsUs > maxUs)) {
                                codec.queueInputBuffer(inIdx, 0, 0, 0L, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                                sawInputEos = true;
                            } else {
                                codec.queueInputBuffer(inIdx, 0, sampleSize, Math.max(0L, ptsUs), 0);
                                extractor.advance();
                            }
                        }
                    }
                }

                int outIdx = codec.dequeueOutputBuffer(info, 10000);
                if (outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    MediaFormat outFmt = codec.getOutputFormat();
                    if (outFmt.containsKey(MediaFormat.KEY_SAMPLE_RATE)) {
                        sampleRate = outFmt.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                    }
                    if (outFmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) {
                        channelCount = outFmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                    }
                } else if (outIdx >= 0) {
                    ByteBuffer outBuf = codec.getOutputBuffer(outIdx);
                    if (outBuf != null && info.size > 0) {
                        outBuf.position(info.offset);
                        outBuf.limit(info.offset + info.size);
                        byte[] raw = new byte[info.size];
                        outBuf.get(raw);
                        short[] samples = bytesToShortsLE(raw);
                        int safeCh = Math.max(1, channelCount);
                        int frames = samples.length / safeCh;
                        double step = (double) Math.max(8000, sampleRate) / targetRate;
                        while (srcCursor < frames && monoPcm.size() < maxTargetSamples * 2) {
                            int fIdx = Math.min(frames - 1, (int) srcCursor);
                            long sum = 0L;
                            for (int c = 0; c < safeCh; c++) {
                                sum += samples[fIdx * safeCh + c];
                            }
                            short mono = (short) (sum / safeCh);
                            monoPcm.write(mono & 0xFF);
                            monoPcm.write((mono >> 8) & 0xFF);
                            srcCursor += step;
                        }
                        srcCursor -= frames;
                        if (srcCursor < 0) srcCursor = 0.0;
                    }
                    codec.releaseOutputBuffer(outIdx, false);
                    if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) {
                        sawOutputEos = true;
                    }
                }
            }

            byte[] pcmBytes = monoPcm.toByteArray();
            if (pcmBytes.length < 1600) {
                return null;
            }
            byte[] wavBytes = wrapPcmAsWav(pcmBytes, targetRate, 1, 16);
            return Base64.encodeToString(wavBytes, Base64.NO_WRAP);
        } catch (Exception ignored) {
            return null;
        } finally {
            if (codec != null) {
                try { codec.stop(); } catch (Exception ignored) {}
                try { codec.release(); } catch (Exception ignored) {}
            }
            try { extractor.release(); } catch (Exception ignored) {}
        }
    }

    /**
     * Mixes dubbed segments (WAV or MP3 Base64) locally on device into a 24 kHz mono WAV byte array.
     */
    public static byte[] mixSegmentsToWav(Context ctx, List<Models.DubSegment> readySegments, double durationSec)
            throws IOException {
        final int outRate = 24000;
        double maxSegEnd = 0.0;
        for (Models.DubSegment s : readySegments) {
            if (s.end > maxSegEnd) maxSegEnd = s.end;
        }
        double totalSec = Math.max(2.0, Math.max(durationSec, maxSegEnd + 0.5));
        int totalSamples = (int) Math.ceil(totalSec * outRate);
        float[] mixBuf = new float[totalSamples];

        int decodedCount = 0;
        for (int i = 0; i < readySegments.size(); i++) {
            Models.DubSegment seg = readySegments.get(i);
            if (seg.audioBase64 == null || seg.audioBase64.isEmpty()) continue;

            byte[] rawAudio = Base64.decode(seg.audioBase64, Base64.DEFAULT);
            PcmClip clip = decodeAudioToMono(ctx, rawAudio, seg.audioMimeType, outRate, i);
            if (clip == null || clip.samples.length == 0) continue;

            decodedCount++;
            double slotDur = Math.max(0.8, seg.end - seg.start);
            double clipDur = (double) clip.samples.length / outRate;
            double fitRate = 1.0;
            if (clipDur > slotDur) {
                fitRate = Math.max(1.0, Math.min(1.38, clipDur / slotDur));
            }

            int startSample = Math.max(0, (int) Math.round(seg.start * outRate));
            int outLen = (int) Math.floor(clip.samples.length / fitRate);
            for (int j = 0; j < outLen && (startSample + j) < totalSamples; j++) {
                int srcIdx = Math.min(clip.samples.length - 1, (int) Math.floor(j * fitRate));
                mixBuf[startSample + j] += clip.samples[srcIdx] / 32768f;
            }
        }

        if (decodedCount == 0) {
            throw new IOException("No dubbed audio clips could be decoded.");
        }

        byte[] pcmOut = new byte[totalSamples * 2];
        for (int i = 0; i < totalSamples; i++) {
            float v = Math.max(-0.98f, Math.min(0.98f, mixBuf[i]));
            short s = (short) Math.round(v * 32767f);
            pcmOut[i * 2] = (byte) (s & 0xFF);
            pcmOut[i * 2 + 1] = (byte) ((s >> 8) & 0xFF);
        }
        return wrapPcmAsWav(pcmOut, outRate, 1, 16);
    }

    private static class PcmClip {
        final short[] samples;
        PcmClip(short[] samples) {
            this.samples = samples;
        }
    }

    private static PcmClip decodeAudioToMono(Context ctx, byte[] bytes, String mimeType, int targetRate, int idx) {
        if (bytes.length >= 44
                && bytes[0] == 'R' && bytes[1] == 'I' && bytes[2] == 'F' && bytes[3] == 'F') {
            PcmClip parsed = parseWavToMono(bytes, targetRate);
            if (parsed != null) return parsed;
        }

        String ext = (mimeType != null && mimeType.contains("wav")) ? ".wav" : ".mp3";
        File tmp = new File(ctx.getCacheDir(), "mix_clip_" + idx + "_" + System.currentTimeMillis() + ext);
        MediaExtractor extractor = new MediaExtractor();
        MediaCodec codec = null;
        try {
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(bytes);
            }
            extractor.setDataSource(tmp.getAbsolutePath());
            if (extractor.getTrackCount() == 0) return null;
            MediaFormat fmt = extractor.getTrackFormat(0);
            String mime = fmt.getString(MediaFormat.KEY_MIME);
            if (mime == null) return null;
            extractor.selectTrack(0);

            int sampleRate = fmt.containsKey(MediaFormat.KEY_SAMPLE_RATE)
                    ? fmt.getInteger(MediaFormat.KEY_SAMPLE_RATE) : 24000;
            int channels = fmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT)
                    ? fmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT) : 1;

            codec = MediaCodec.createDecoderByType(mime);
            codec.configure(fmt, null, null, 0);
            codec.start();

            ByteArrayOutputStream pcm = new ByteArrayOutputStream();
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            boolean inEos = false;
            boolean outEos = false;

            while (!outEos) {
                if (!inEos) {
                    int inIdx = codec.dequeueInputBuffer(10000);
                    if (inIdx >= 0) {
                        ByteBuffer inBuf = codec.getInputBuffer(inIdx);
                        if (inBuf != null) {
                            int sz = extractor.readSampleData(inBuf, 0);
                            if (sz < 0) {
                                codec.queueInputBuffer(inIdx, 0, 0, 0L, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                                inEos = true;
                            } else {
                                codec.queueInputBuffer(inIdx, 0, sz, Math.max(0L, extractor.getSampleTime()), 0);
                                extractor.advance();
                            }
                        }
                    }
                }

                int outIdx = codec.dequeueOutputBuffer(info, 10000);
                if (outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    MediaFormat outFmt = codec.getOutputFormat();
                    if (outFmt.containsKey(MediaFormat.KEY_SAMPLE_RATE)) {
                        sampleRate = outFmt.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                    }
                    if (outFmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) {
                        channels = outFmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                    }
                } else if (outIdx >= 0) {
                    ByteBuffer outBuf = codec.getOutputBuffer(outIdx);
                    if (outBuf != null && info.size > 0) {
                        outBuf.position(info.offset);
                        outBuf.limit(info.offset + info.size);
                        byte[] chunk = new byte[info.size];
                        outBuf.get(chunk);
                        pcm.write(chunk);
                    }
                    codec.releaseOutputBuffer(outIdx, false);
                    if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) {
                        outEos = true;
                    }
                }
            }

            short[] all = bytesToShortsLE(pcm.toByteArray());
            return new PcmClip(resampleToMono(all, sampleRate, channels, targetRate));
        } catch (Exception ignored) {
            return null;
        } finally {
            if (codec != null) {
                try { codec.stop(); } catch (Exception ignored) {}
                try { codec.release(); } catch (Exception ignored) {}
            }
            try { extractor.release(); } catch (Exception ignored) {}
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
        }
    }

    private static PcmClip parseWavToMono(byte[] wav, int targetRate) {
        ByteBuffer bb = ByteBuffer.wrap(wav).order(ByteOrder.LITTLE_ENDIAN);
        int pos = 12;
        int sampleRate = 24000;
        int channels = 1;
        byte[] dataBytes = null;

        while (pos + 8 <= wav.length) {
            String chunkId = new String(wav, pos, 4);
            int chunkSize = bb.getInt(pos + 4);
            pos += 8;
            if (chunkSize < 0 || pos + chunkSize > wav.length) break;

            if ("fmt ".equals(chunkId) && chunkSize >= 16) {
                channels = Math.max(1, bb.getShort(pos + 2));
                sampleRate = Math.max(8000, bb.getInt(pos + 4));
            } else if ("data".equals(chunkId)) {
                dataBytes = new byte[chunkSize];
                System.arraycopy(wav, pos, dataBytes, 0, chunkSize);
                break;
            }
            pos += chunkSize + (chunkSize % 2);
        }
        if (dataBytes == null || dataBytes.length < 2) return null;
        return new PcmClip(resampleToMono(bytesToShortsLE(dataBytes), sampleRate, channels, targetRate));
    }

    private static short[] resampleToMono(short[] interleaved, int srcRate, int channels, int targetRate) {
        int ch = Math.max(1, channels);
        int srcFrames = interleaved.length / ch;
        if (srcFrames == 0) return new short[0];

        short[] mono = new short[srcFrames];
        for (int i = 0; i < srcFrames; i++) {
            int sum = 0;
            for (int c = 0; c < ch; c++) {
                sum += interleaved[i * ch + c];
            }
            mono[i] = (short) (sum / ch);
        }
        if (srcRate == targetRate) return mono;

        int outFrames = Math.max(1, (int) Math.round((double) srcFrames * targetRate / srcRate));
        short[] resampled = new short[outFrames];
        double ratio = (double) (srcFrames - 1) / Math.max(1, outFrames - 1);
        for (int i = 0; i < outFrames; i++) {
            double idx = i * ratio;
            int lo = Math.min(srcFrames - 1, (int) idx);
            int hi = Math.min(srcFrames - 1, lo + 1);
            double frac = idx - lo;
            resampled[i] = (short) Math.round(mono[lo] * (1.0 - frac) + mono[hi] * frac);
        }
        return resampled;
    }

    private static short[] bytesToShortsLE(byte[] bytes) {
        int count = bytes.length / 2;
        short[] out = new short[count];
        ByteBuffer.wrap(bytes, 0, count * 2).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().get(out);
        return out;
    }

    private static byte[] wrapPcmAsWav(byte[] pcmBytes, int sampleRate, int channels, int bitsPerSample) {
        int byteRate = sampleRate * channels * bitsPerSample / 8;
        int blockAlign = channels * bitsPerSample / 8;
        int totalDataLen = pcmBytes.length;
        int riffChunkSize = 36 + totalDataLen;

        ByteBuffer hdr = ByteBuffer.allocate(44 + totalDataLen).order(ByteOrder.LITTLE_ENDIAN);
        hdr.put(new byte[]{'R', 'I', 'F', 'F'});
        hdr.putInt(riffChunkSize);
        hdr.put(new byte[]{'W', 'A', 'V', 'E'});
        hdr.put(new byte[]{'f', 'm', 't', ' '});
        hdr.putInt(16);
        hdr.putShort((short) 1);
        hdr.putShort((short) channels);
        hdr.putInt(sampleRate);
        hdr.putInt(byteRate);
        hdr.putShort((short) blockAlign);
        hdr.putShort((short) bitsPerSample);
        hdr.put(new byte[]{'d', 'a', 't', 'a'});
        hdr.putInt(totalDataLen);
        hdr.put(pcmBytes);
        return hdr.array();
    }

    /**
     * Computes normalized waveform peak bars (0.08..1.0) from an 8 kHz mono WAV Base64 string.
     */
    public static float[] buildPeaksFromWavBase64(String wavBase64, int barCount) {
        int count = Math.max(24, barCount);
        float[] peaks = new float[count];
        for (int i = 0; i < count; i++) peaks[i] = 0.14f;
        if (wavBase64 == null || wavBase64.isEmpty()) return peaks;
        try {
            byte[] wav = Base64.decode(wavBase64, Base64.DEFAULT);
            if (wav.length <= 48) return peaks;
            int pcmBytes = wav.length - 44;
            int totalSamples = pcmBytes / 2;
            if (totalSamples <= 0) return peaks;
            int step = Math.max(1, totalSamples / count);
            ByteBuffer bb = ByteBuffer.wrap(wav, 44, pcmBytes).order(ByteOrder.LITTLE_ENDIAN);
            float globalMax = 0.01f;
            for (int b = 0; b < count; b++) {
                int start = b * step;
                int end = Math.min(totalSamples, start + step);
                float maxAmp = 0f;
                int stride = Math.max(1, (end - start) / 32);
                for (int s = start; s < end; s += stride) {
                    float v = Math.abs(bb.getShort(s * 2)) / 32768f;
                    if (v > maxAmp) maxAmp = v;
                }
                peaks[b] = maxAmp;
                if (maxAmp > globalMax) globalMax = maxAmp;
            }
            for (int b = 0; b < count; b++) {
                peaks[b] = Math.max(0.10f, Math.min(1.0f, peaks[b] / globalMax));
            }
        } catch (Exception ignored) {
            // keep default baseline peaks
        }
        return peaks;
    }
}

