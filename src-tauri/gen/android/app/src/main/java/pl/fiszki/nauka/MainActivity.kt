package pl.fiszki.nauka

import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // Aplikacja nie wchodzi pod pasek stanu, pasek nawigacji ani klawiaturę:
    // odsuwamy całą zawartość o ich wysokość (klawiatura zmniejsza widok, więc pole odpowiedzi zostaje widoczne).
    val root = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
      )
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.CONSUMED
    }

    // Systemowy przycisk/gest Wstecz cofa w historii ekranów aplikacji (zakładki, sesje, kategorie, menu).
    // Dopiero gdy nie ma już dokąd wrócić, zachowuje się jak zwykle (wyjście z aplikacji).
    val back = object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        val web = findWebView(root)
        if (web != null && web.canGoBack()) {
          web.goBack()
        } else {
          isEnabled = false
          onBackPressedDispatcher.onBackPressed()
          isEnabled = true
        }
      }
    }
    onBackPressedDispatcher.addCallback(this, back)
  }

  private fun findWebView(view: View): WebView? {
    if (view is WebView) return view
    if (view is ViewGroup) {
      for (i in 0 until view.childCount) {
        findWebView(view.getChildAt(i))?.let { return it }
      }
    }
    return null
  }
}
