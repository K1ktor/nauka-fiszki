package pl.fiszki.nauka

import android.app.Activity
import androidx.core.content.ContextCompat
import androidx.credentials.CredentialManager
import androidx.credentials.CredentialManagerCallback
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetCredentialResponse
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential

@InvokeArg
class SignInArgs {
  lateinit var clientId: String
}

/**
 * Logowanie Google na Androidzie przez systemowe okienko (Credential Manager).
 * Okienko wysuwa się nad aplikacją, więc nie przechodzimy do przeglądarki (Android usypia wtedy aplikację).
 * Zwraca id_token Google, który front przekazuje do Firebase (signInWithCredential).
 */
@TauriPlugin
class GoogleSignInPlugin(private val activity: Activity) : Plugin(activity) {
  @Command
  fun signIn(invoke: Invoke) {
    val args = invoke.parseArgs(SignInArgs::class.java)
    val option = GetSignInWithGoogleOption.Builder(args.clientId).build()
    val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
    CredentialManager.create(activity).getCredentialAsync(
      activity,
      request,
      null,
      ContextCompat.getMainExecutor(activity),
      object : CredentialManagerCallback<GetCredentialResponse, GetCredentialException> {
        override fun onResult(result: GetCredentialResponse) {
          val cred = result.credential
          if (cred is CustomCredential && cred.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
            val ret = JSObject()
            ret.put("idToken", GoogleIdTokenCredential.createFrom(cred.data).idToken)
            invoke.resolve(ret)
          } else {
            invoke.reject("Nieoczekiwany typ danych logowania: ${cred.type}")
          }
        }

        override fun onError(e: GetCredentialException) {
          when (e) {
            is GetCredentialCancellationException -> invoke.reject("cancelled")
            is NoCredentialException -> invoke.reject("Na tym telefonie nie ma konta Google. Dodaj je w Ustawieniach Androida.")
            else -> invoke.reject("Logowanie Google nie powiodło się: ${e.message ?: e.type}")
          }
        }
      }
    )
  }
}
