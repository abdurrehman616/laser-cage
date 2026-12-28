package com.lasercage.game;

import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.security.MessageDigest;

/** Reports the SHA-1 of the certificate this copy of the app is signed with, so Google sign-in setup problems can be diagnosed. */
@CapacitorPlugin(name = "SignerInfo")
public class SignerInfoPlugin extends Plugin {
    private static String sha1(Signature s) throws Exception {
        byte[] d = MessageDigest.getInstance("SHA-1").digest(s.toByteArray());
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < d.length; i++) { if (i > 0) b.append(':'); b.append(String.format("%02X", d[i])); }
        return b.toString();
    }

    @PluginMethod
    public void get(PluginCall call) {
        try {
            PackageManager pm = getContext().getPackageManager();
            String pkg = getContext().getPackageName();
            JSArray current = new JSArray(), history = new JSArray();
            if (Build.VERSION.SDK_INT >= 28) {
                PackageInfo pi = pm.getPackageInfo(pkg, PackageManager.GET_SIGNING_CERTIFICATES);
                android.content.pm.SigningInfo si = pi.signingInfo;
                if (si.hasMultipleSigners()) { for (Signature s : si.getApkContentsSigners()) current.put(sha1(s)); }
                else {
                    Signature[] h = si.getSigningCertificateHistory();
                    for (Signature s : h) history.put(sha1(s));
                    if (h.length > 0) current.put(sha1(h[0]));
                }
            } else {
                @SuppressWarnings("deprecation") PackageInfo pi = pm.getPackageInfo(pkg, PackageManager.GET_SIGNATURES);
                for (Signature s : pi.signatures) current.put(sha1(s));
            }
            JSObject r = new JSObject();
            r.put("current", current); r.put("history", history); r.put("package", pkg);
            call.resolve(r);
        } catch (Exception e) { call.reject(e.toString()); }
    }
}
