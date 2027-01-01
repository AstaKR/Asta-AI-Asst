import { useEmailCode } from "../lib/useEmailCode";
import { router } from "expo-router";
import { useState } from "react";
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native";

import { ApiError, api } from "../api";
import { useAuth } from "../auth";
import { getApiUrl } from "../config";
import { LegalLinks } from "../components/LegalLinks";
import { AstaBot } from "../components/AstaBot";
import { Banner, Button, Field, colors, fonts, Muted, Screen, Title } from "../components/ui";

type Mode = "login" | "register" | "reset";

export default function Login() {
  const { signIn } = useAuth();
  const [mode, setMode] = useState<Mode>("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const otp = useEmailCode();
  const { sentTo, code } = otp;
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);

  const send = () => run(async () => {
    otp.begin(await api.requestPasswordReset(email.trim()));
  }, "Could not send the code");

  async function run(fn: () => Promise<void>, fallback: string) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : fallback);
    } finally {
      setBusy(false);
    }
  }

  function go(next: Mode) {
    setVisible(false);
    setMode(next);
    setError("");
    setNotice("");
    otp.begin();

    setPassword("");
  }

  const submit = () =>
    run(async () => {
      const { token, ...user } =
        mode === "login"
          ? await api.login(username.trim(), password)
          : await api.register(username.trim(), password, email.trim(), name.trim() || undefined);
      await signIn(token, user);
      // New accounts land on Settings so they can confirm their email (needed to reset a forgotten password).
      router.replace(mode === "register" ? "/settings" : "/home");
    }, "Something went wrong");

  const isLogin = mode === "login";
  const link = { color: colors.brand, textAlign: "center" as const, fontFamily: fonts.sansBold, fontSize: 15 };
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 28, width: "100%", maxWidth: 480, alignSelf: "center" }}>
          <View style={{ flexDirection:"row", gap:8, alignItems:"center", paddingVertical:12 }}>
            <Image source={require("../../assets/icon.png")} style={{width:32,height:32,borderRadius:9}} />
            <Text style={{color:colors.ink,fontFamily:fonts.display,fontSize:21}}>Asta Talk</Text>
          </View>
          {isLogin ? (
            <View style={{flexDirection:"row", justifyContent:"center", alignItems:"flex-end", gap:16, marginVertical:22}}>
              <View style={{alignItems:"center",gap:6}}>
                <Text style={{fontFamily:fonts.sansBold,color:colors.ink}}>வணக்கம்!</Text>
                <Image source={require("../../assets/partner-0.png")} style={{width:78,height:78}} />
              </View>
              <View style={{marginBottom:44}}><AstaBot active={busy} /></View>
              <View style={{alignItems:"center",gap:6}}>
                <Text style={{fontFamily:fonts.sansBold,color:colors.ink}}>नमस्ते!</Text>
                <Image source={require("../../assets/partner-1.png")} style={{width:78,height:78}} />
              </View>
            </View>
          ) : null}
          <Title>{isLogin ? "Welcome back" : mode === "register" ? "Create your account" : "Reset your password"}</Title>
          {mode !== "reset" && (
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => go(isLogin ? "register" : "login")}
              style={{ minHeight:48, justifyContent:"center", marginBottom:10 }}>
              <Text style={{color:colors.muted}}>{isLogin ? "New to Asta Talk? " : "Already have an account? "}
                <Text style={{color:colors.brand, fontFamily:fonts.sansBold}}>{isLogin ? "Create account" : "Sign in"}</Text>
              </Text>
            </Pressable>
          )}
          {notice ? <Banner tone="info">{notice}</Banner> : null}
          {error ? <Banner tone="danger">{error}</Banner> : null}
          {mode === "reset" ? (
            <View>
              {!sentTo ? (
                <>
                  <Muted style={{ marginBottom: 12 }}>
                    Enter the email you confirmed in your account Settings. We email you a code. If you never confirmed an email, ask an administrator.
                  </Muted>
                  <Field label="Email" placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" value={email} onChangeText={setEmail} maxLength={254} />
                  <Button
                    label="Send code"
                    busy={busy}
                    disabled={!email.includes("@")}
                    onPress={send}
                  />
                </>
              ) : (
                <>
                  <Muted style={{ marginBottom: 12 }}>If that email is confirmed on an account, a code was sent to {sentTo}.</Muted>
                  <Muted style={{marginBottom:8}}>{otp.hint}</Muted>
          <Field label="Email code" keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" value={code} onChangeText={otp.enter} />
                  <Field label="New password (8+ characters)" secureTextEntry={!visible} autoCapitalize="none" autoComplete="new-password" textContentType="newPassword" value={password} onChangeText={setPassword} maxLength={128} />
                  <Pressable accessibilityRole="button" style={{minHeight:44}} onPress={() => setVisible(!visible)}><Text style={link}>{visible ? "Hide password" : "Show password"}</Text></Pressable>
                  <Button
                    label="Set new password"
                    busy={busy}
                    disabled={otp.expired || code.trim().length < 4 || password.length < 8}
                    onPress={() =>
                      run(async () => {
                        await api.confirmPasswordReset(email.trim(), code.trim(), password);
                        go("login");
                        setNotice("Password changed. Sign in with your new password.");
                      }, "Could not reset the password")
                    }
                  />
                  <Button label={otp.resendLabel} variant="secondary" disabled={busy || otp.wait > 0} onPress={send} style={{ marginTop: 10 }} />
          <Button label="Use a different email" variant="secondary" disabled={busy} onPress={() => go("reset")} style={{ marginTop: 10 }} />
                </>
              )}
              <Pressable disabled={busy} onPress={() => go("login")} style={{ marginTop: 14 }}>
                <Text style={link}>Back to sign in</Text>
              </Pressable>
            </View>
          ) : (
            <View>
              <Field
                label="Username"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="username"
                textContentType="username"
                value={username}
                onChangeText={setUsername}
                maxLength={30}
              />
              {!isLogin ? (
                <Field label="Email" placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" value={email} onChangeText={setEmail} maxLength={254} />
              ) : null}
              {!isLogin ? <Field label="Display name (optional)" value={name} onChangeText={setName} maxLength={60} /> : null}
              <Field
                label={isLogin ? "Password" : "Password (8 or more characters)"}
                secureTextEntry={!visible}
                autoCapitalize="none"
                autoComplete={isLogin ? "current-password" : "new-password"}
                textContentType={isLogin ? "password" : "newPassword"}
                value={password}
                onChangeText={setPassword}
                maxLength={128}
              />
              <View style={{flexDirection:"row",justifyContent:"space-between",flexWrap:"wrap",marginBottom:8}}>
                <Pressable accessibilityRole="button" onPress={() => setVisible(!visible)} style={{minHeight:44,justifyContent:"center"}}>
                  <Text style={link}>{visible ? "Hide password" : "Show password"}</Text>
                </Pressable>
                {isLogin && <Pressable accessibilityRole="button" disabled={busy} onPress={() => go("reset")} style={{minHeight:44,justifyContent:"center"}}>
                  <Text style={link}>Forgot password?</Text>
                </Pressable>}
              </View>
              {!isLogin ? <Muted style={{ marginBottom: 10, fontSize: 13 }}>By creating an account you agree to the Terms and Privacy policy.</Muted> : null}
              <Button
                label={isLogin ? "Sign in" : "Create account"}
                onPress={submit}
                busy={busy}
                disabled={username.trim().length < 3 || password.length < (isLogin ? 1 : 8) || (!isLogin && !email.includes("@"))}
              />
            </View>
          )}
          <View style={{ marginTop: 10 }}><LegalLinks /></View>
          <Pressable
            onPress={() => router.push("/server")}
            style={{ marginTop: 10, minHeight: 48, alignItems: "center", justifyContent: "center" }}
            accessibilityRole="button"
            accessibilityLabel={`Server ${getApiUrl().replace(/^https?:\/\//, "")}. Change server`}
          >
            <Text style={{ color: colors.muted, fontSize: 13 }}>
              Server: {getApiUrl().replace(/^https?:\/\//, "")} · <Text style={{ color: colors.brand }}>Change</Text>
            </Text>
          </Pressable>
        </ScrollView>
      </Screen>
    </KeyboardAvoidingView>
  );
}
