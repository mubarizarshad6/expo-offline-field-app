import { useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Banner, Button, T } from '@/components/ui';
import { Field } from '@/features/proof/fields';
import { useSession } from '@/services/SessionProvider';
import { useTheme } from '@/theme';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function SignInScreen() {
  const theme = useTheme();
  const { sendCode, verifyCode } = useSession();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.color.background }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'center' }}>
        <View style={{ padding: theme.space(6), gap: theme.space(5), maxWidth: 480, width: '100%', alignSelf: 'center' }}>
          <View style={{ gap: theme.space(2) }}>
            <T variant="display">Groundwork</T>
            <T tone="muted">Your jobs for the day, even without signal.</T>
          </View>

          {error ? <Banner tone="danger" icon="alert-circle" title={error} /> : null}

          {step === 'email' ? (
            <>
              <Field
                label="Work email"
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                placeholder="you@company.com"
              />
              <Button
                label="Send sign-in code"
                loading={busy}
                disabled={!EMAIL.test(email.trim())}
                onPress={() =>
                  run(async () => {
                    await sendCode(email.trim());
                    setStep('code');
                  })
                }
              />
            </>
          ) : (
            <>
              <Field
                label="6-digit code"
                hint={`Sent to ${email.trim()}`}
                value={code}
                onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
                keyboardType="number-pad"
                autoComplete="one-time-code"
                textContentType="oneTimeCode"
              />
              <Button
                label="Sign in"
                loading={busy}
                disabled={code.length !== 6}
                onPress={() => run(() => verifyCode(email.trim(), code))}
              />
              <Button label="Use a different email" variant="ghost" onPress={() => setStep('email')} />
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
