package com.philosophylarp.japanesetutor;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.util.Log;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.Locale;

/**
 * Android shell for the Japanese A1 Conversation Tutor.
 *
 * The whole web app lives in assets/ and runs offline inside a WebView. Because Android
 * WebView has no Web Speech API, two small JavaScript bridges replace it with native
 * Android services:
 *   window.AndroidTTS.speak(text, rate)   -> android.speech.tts.TextToSpeech (ja-JP)
 *   window.AndroidSTT.start() / stop()    -> android.speech.SpeechRecognizer (ja-JP)
 * Results are pushed back with window.__jtSttResult(text, isFinal) / window.__jtSttError(msg).
 */
public class MainActivity extends Activity {

    private static final String TAG = "JapaneseTutor";
    private static final int REQ_MIC = 42;
    private static final int REQ_NOTIFICATIONS = 43;
    private boolean pendingReminder;
    private int pendingHour, pendingMinute;

    private WebView web;
    private TextToSpeech tts;
    private boolean ttsReady = false;
    private String pendingSpeakText = null;
    private float pendingSpeakRate = 1f;
    private SpeechRecognizer recognizer;
    private boolean wantStartAfterPermission = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        WebView.setWebContentsDebuggingEnabled(true);   // lets `adb` + chrome://inspect debug the WebView (debug builds only)
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportZoom(false);
        web.setBackgroundColor(0xFFF4EFE4);
        web.setWebViewClient(new WebViewClient());
        web.addJavascriptInterface(new TtsBridge(), "AndroidTTS");
        web.addJavascriptInterface(new SttBridge(), "AndroidSTT");
        web.addJavascriptInterface(new ReminderBridge(), "AndroidReminder");
        setContentView(web, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.loadUrl("file:///android_asset/index.html" + (getIntent().getBooleanExtra("daily", false) ? "#daily" : ""));
        StudyReminder.schedule(this);

        tts = new TextToSpeech(getApplicationContext(), new TextToSpeech.OnInitListener() {
            @Override
            public void onInit(int status) {
                if (status != TextToSpeech.SUCCESS) {
                    Log.w(TAG, "TTS init failed: " + status);
                    return;
                }
                int r = tts.setLanguage(Locale.JAPANESE);
                ttsReady = (r != TextToSpeech.LANG_MISSING_DATA && r != TextToSpeech.LANG_NOT_SUPPORTED);
                if (!ttsReady) {
                    Log.w(TAG, "Japanese TTS voice data missing (result " + r + ")");
                    Toast.makeText(getApplicationContext(),
                            "Japanese text-to-speech voice is not installed on this phone",
                            Toast.LENGTH_LONG).show();
                }
                if (pendingSpeakText != null) {
                    String t = pendingSpeakText;
                    float rate = pendingSpeakRate;
                    pendingSpeakText = null;
                    doSpeak(t, rate);
                }
            }
        });
    }

    private class ReminderBridge {
        @JavascriptInterface public String state() { return StudyReminder.state(MainActivity.this); }
        @JavascriptInterface public void configure(final boolean enabled, final int hour, final int minute) {
            runOnUiThread(() -> {
                pendingReminder = enabled;
                pendingHour = hour;
                pendingMinute = minute;
                if (enabled && Build.VERSION.SDK_INT >= 33 &&
                    checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIFICATIONS);
                    return;
                }
                StudyReminder.configure(MainActivity.this, enabled, hour, minute);
                pendingReminder = false;
                pushJs("window.__jtReminderChanged && window.__jtReminderChanged()");
            });
        }
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent.getBooleanExtra("daily", false)) {
            pushJs("window.__jtOpenDaily && window.__jtOpenDaily()");
            intent.removeExtra("daily");
        }
    }

    private void doSpeak(String text, float rate) {
        if (tts == null) return;
        tts.setSpeechRate(rate);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "jt");
        } else {
            tts.speak(text, TextToSpeech.QUEUE_FLUSH, null);
        }
    }

    private class TtsBridge {
        @JavascriptInterface
        public void speak(final String text, final double rate) {
            if (text == null) return;
            final float r = (float) (rate > 0 ? rate : 1.0);
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (!ttsReady) {
                        pendingSpeakText = text;
                        pendingSpeakRate = r;
                        return;
                    }
                    doSpeak(text, r);
                }
            });
        }

        @JavascriptInterface
        public void stop() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (tts != null) tts.stop();
                }
            });
        }
    }

    private class SttBridge {
        @JavascriptInterface
        public void start() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    startListeningWithPermission();
                }
            });
        }

        @JavascriptInterface
        public void stop() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    stopListening();
                }
            });
        }
    }

    private void startListeningWithPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            wantStartAfterPermission = true;
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC);
            return;
        }
        beginRecognition();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_NOTIFICATIONS) {
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            StudyReminder.configure(this, pendingReminder && granted, pendingHour, pendingMinute);
            pendingReminder = false;
            pushJs("window.__jtReminderChanged && window.__jtReminderChanged()");
            return;
        }
        if (requestCode != REQ_MIC) return;
        boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
        if (granted && wantStartAfterPermission) {
            beginRecognition();
        } else if (!granted) {
            pushJs("window.__jtSttError('Microphone permission was blocked. Allow the microphone for this app, or type your answer.')");
        }
        wantStartAfterPermission = false;
    }

    private void beginRecognition() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                && !SpeechRecognizer.isRecognitionAvailable(this)) {
            pushJs("window.__jtSttError('Speech recognition is not available on this phone. You can type your answer instead.')");
            return;
        }
        stopListening();
        recognizer = SpeechRecognizer.createSpeechRecognizer(this);
        recognizer.setRecognitionListener(new RecognitionListener() {
            @Override public void onReadyForSpeech(Bundle params) {}
            @Override public void onBeginningOfSpeech() {}
            @Override public void onRmsChanged(float rmsdB) {}
            @Override public void onBufferReceived(byte[] buffer) {}
            @Override public void onEndOfSpeech() {}

            @Override
            public void onError(int error) {
                String m;
                switch (error) {
                    case SpeechRecognizer.ERROR_NO_MATCH:
                        m = "I didn’t catch any Japanese. Tap the mic and try again, or type.";
                        break;
                    case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                        m = "I didn’t hear anything. Tap the mic and speak, or type your answer.";
                        break;
                    case SpeechRecognizer.ERROR_NETWORK:
                    case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                        m = "Speech recognition needs a network connection on this phone (or offline Japanese speech in your keyboard settings). You can type instead.";
                        break;
                    case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                        m = "Microphone permission was blocked.";
                        break;
                    default:
                        m = "Speech recognition error (" + error + "). You can type your answer instead.";
                }
                pushJs("window.__jtSttError(" + jsQuote(m) + ")");
            }

            @Override
            public void onResults(Bundle results) {
                ArrayList<String> list = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                String text = (list != null && !list.isEmpty()) ? list.get(0) : "";
                pushJs("window.__jtSttResult(" + jsQuote(text) + ", true)");
            }

            @Override
            public void onPartialResults(Bundle partialResults) {
                ArrayList<String> list = partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                if (list != null && !list.isEmpty()) {
                    pushJs("window.__jtSttResult(" + jsQuote(list.get(0)) + ", false)");
                }
            }

            @Override public void onEvent(int eventType, Bundle params) {}
        });
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ja-JP");
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "ja-JP");
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        recognizer.startListening(intent);
    }

    private void stopListening() {
        if (recognizer != null) {
            try { recognizer.stopListening(); } catch (Exception e) { /* ignore */ }
            try { recognizer.destroy(); } catch (Exception e) { /* ignore */ }
            recognizer = null;
        }
    }

    private static String jsQuote(String s) {
        if (s == null) s = "";
        return "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n").replace("\r", "") + "\"";
    }

    private void pushJs(final String code) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (web != null) web.evaluateJavascript(code, null);
            }
        });
    }

    @Override
    protected void onDestroy() {
        stopListening();
        if (tts != null) {
            try { tts.stop(); tts.shutdown(); } catch (Exception e) { /* ignore */ }
            tts = null;
        }
        if (web != null) {
            try { web.destroy(); } catch (Exception e) { /* ignore */ }
            web = null;
        }
        super.onDestroy();
    }
}
