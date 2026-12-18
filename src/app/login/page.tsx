import { login } from "../actions";

export default function Login() {
  return (
    <main className="mx-auto max-w-sm px-6 py-24">
      <p className="text-sm tracking-[0.3em] text-[#C9A96E]">TOTALITY</p>
      <h1 className="text-2xl font-semibold mt-1 mb-8">Content Intelligence</h1>
      <form action={login} className="space-y-4">
        <input name="password" type="password" required autoFocus placeholder="Password"
          className="w-full rounded-md bg-slate-900 border border-slate-700 px-3 py-2" />
        <button className="w-full rounded-md bg-[#C9A96E] text-[#0E1A24] font-semibold py-2">Sign in</button>
      </form>
    </main>
  );
}
