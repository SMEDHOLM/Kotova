import { type FormEvent, useState } from 'react';
import { supabase } from './supabaseClient';

export default function LoginForm() {
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);

  // Authenticate against the isolated Supabase demo project.
  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setErrorMsg('');
    setSubmitting(true);

    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) setErrorMsg(error.message);
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Kirjautuminen epäonnistui.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      className="max-w-sm mx-auto mt-12 bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-4"
    >
      <div>
        <h2 className="text-lg font-semibold text-slate-900">Kirjaudu sisään</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Siivousvuorojen toiminnanohjaus (Työnjohto / Siivooja)
        </p>
      </div>

      <label className="block space-y-1">
        <span className="text-xs font-medium text-slate-700">Sähköposti</span>
        <input
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="demo@example.com"
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </label>

      <label className="block space-y-1">
        <span className="text-xs font-medium text-slate-700">Salasana</span>
        <input
          type="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="••••••••"
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </label>

      {errorMsg && (
        <p role="alert" className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
          {errorMsg}
        </p>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="w-full rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium py-2 px-4 cursor-pointer disabled:opacity-50"
      >
        {submitting ? 'Kirjaudutaan...' : 'Kirjaudu'}
      </button>
    </form>
  );
}
