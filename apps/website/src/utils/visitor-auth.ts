import { auth } from "@/utils/firebase-config";
import { signInAnonymously, type UserCredential } from "firebase/auth";

let pendingSignIn: Promise<UserCredential> | null = null;

export async function getVisitorUser() {
    await auth.authStateReady();

    if (auth.currentUser) {
        return auth.currentUser;
    }

    if (!pendingSignIn) {
        pendingSignIn = signInAnonymously(auth).finally(() => {
            pendingSignIn = null;
        });
    }
    const credential = await pendingSignIn;
    return credential.user;
}