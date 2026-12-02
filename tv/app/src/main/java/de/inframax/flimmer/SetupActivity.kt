package de.inframax.flimmer

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.inputmethod.EditorInfo
import android.widget.Button
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/** Erste Einrichtung: Adresse des Flimmer-Servers eingeben – komplett per Fernbedienung bedienbar. */
class SetupActivity : Activity() {

    private lateinit var input: EditText
    private lateinit var status: TextView
    private lateinit var connect: Button

    private fun dp(v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()

    private fun rounded(color: Int, stroke: Int? = null) = GradientDrawable().apply {
        cornerRadius = dp(10).toFloat()
        setColor(color)
        if (stroke != null) setStroke(dp(3), stroke)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val accent = Color.parseColor("#6366F1")
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(Color.parseColor("#111827"))
            setPadding(dp(48), dp(32), dp(48), dp(32))
        }
        root.addView(ImageView(this).apply { setImageResource(R.drawable.ic_logo) }, LinearLayout.LayoutParams(dp(96), dp(96)))
        root.addView(TextView(this).apply {
            text = "Flimmer"
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 40f)
            typeface = android.graphics.Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            setPadding(0, dp(12), 0, dp(4))
        })
        root.addView(TextView(this).apply {
            text = "Adresse deines Flimmer-Servers (z. B. 192.168.10.222:8080)"
            setTextColor(Color.parseColor("#9CA3AF"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
            gravity = Gravity.CENTER
            setPadding(0, 0, 0, dp(20))
        })
        input = EditText(this).apply {
            setText(Prefs.serverUrl(this@SetupActivity) ?: Prefs.DEFAULT_URL)
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 24f)
            setSingleLine()
            imeOptions = EditorInfo.IME_ACTION_DONE
            inputType = android.text.InputType.TYPE_TEXT_VARIATION_URI or android.text.InputType.TYPE_CLASS_TEXT
            setPadding(dp(20), dp(14), dp(20), dp(14))
            background = rounded(Color.parseColor("#1F2937"), Color.parseColor("#374151"))
            setOnFocusChangeListener { v, has -> v.background = rounded(Color.parseColor("#1F2937"), if (has) accent else Color.parseColor("#374151")) }
            setOnEditorActionListener { _, id, _ ->
                if (id == EditorInfo.IME_ACTION_DONE) { connect.requestFocus(); true } else false
            }
        }
        root.addView(input, LinearLayout.LayoutParams(dp(620), LinearLayout.LayoutParams.WRAP_CONTENT))
        connect = Button(this).apply {
            text = "Verbinden"
            isAllCaps = false
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f)
            background = rounded(accent)
            setOnFocusChangeListener { v, has ->
                v.background = rounded(if (has) Color.parseColor("#818CF8") else accent, if (has) Color.WHITE else null)
                v.scaleX = if (has) 1.06f else 1f
                v.scaleY = if (has) 1.06f else 1f
            }
            setOnClickListener { tryConnect() }
        }
        root.addView(connect, LinearLayout.LayoutParams(dp(320), dp(64)).apply { topMargin = dp(24) })
        status = TextView(this).apply {
            setTextColor(Color.parseColor("#FCA5A5"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
            gravity = Gravity.CENTER
            setPadding(0, dp(16), 0, 0)
        }
        root.addView(status)
        setContentView(root)
        connect.requestFocus()
    }

    private fun tryConnect() {
        val url = Prefs.normalize(input.text.toString())
        status.setTextColor(Color.parseColor("#9CA3AF"))
        status.text = "Verbinde mit $url …"
        connect.isEnabled = false
        thread {
            val ok = try {
                val c = URL("$url/api/health").openConnection() as HttpURLConnection
                c.connectTimeout = 5000
                c.readTimeout = 5000
                val code = c.responseCode
                c.disconnect()
                code == 200
            } catch (e: Exception) {
                false
            }
            runOnUiThread {
                connect.isEnabled = true
                if (ok) {
                    Prefs.setServerUrl(this, url)
                    startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP))
                    finish()
                } else {
                    status.setTextColor(Color.parseColor("#FCA5A5"))
                    status.text = "Keine Verbindung zu $url – läuft Flimmer und stimmt die Adresse?"
                    connect.requestFocus()
                }
            }
        }
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        // OK on the text field opens the keyboard; DOWN jumps to the button
        if (keyCode == KeyEvent.KEYCODE_DPAD_DOWN && currentFocus === input) {
            connect.requestFocus(); return true
        }
        if (keyCode == KeyEvent.KEYCODE_DPAD_UP && currentFocus === connect) {
            input.requestFocus(); return true
        }
        return super.onKeyDown(keyCode, event)
    }

    @Suppress("unused")
    private fun View.focusable() = apply { isFocusable = true; isFocusableInTouchMode = true }
}
