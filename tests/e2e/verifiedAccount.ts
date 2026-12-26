import { applyActionCode, createUserWithEmailAndPassword, sendEmailVerification, type Auth } from 'firebase/auth';

export async function createVerifiedAccount(auth: Auth, email: string, password: string) {
  const host = auth.emulatorConfig?.host;
  const port = auth.emulatorConfig?.port;
  const project = auth.app.options.projectId;
  if (!host || !port || !project?.startsWith('demo-')) {
    throw new Error('Verification fixtures require a local Firebase demo project.');
  }
  const result = await createUserWithEmailAndPassword(auth, email, password);
  await sendEmailVerification(result.user);
  const response = await fetch(`http://${host}:${port}/emulator/v1/projects/${project}/oobCodes`);
  if (!response.ok) throw new Error('Could not read the emulator verification link.');
  const codes = await response.json() as { oobCodes: { email: string; oobCode: string; requestType: string }[] };
  const code = codes.oobCodes.find(item => item.email.toLowerCase() === email.toLowerCase() && item.requestType === 'VERIFY_EMAIL');
  if (!code) throw new Error('The emulator did not generate a verification link.');
  await applyActionCode(auth, code.oobCode);
  await result.user.reload();
  await result.user.getIdToken(true);
  return result;
}
