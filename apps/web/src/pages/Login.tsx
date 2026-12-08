import { useState } from 'react';
import { login } from '../lib/auth.ts';
import { errorMessage } from '../lib/http.ts';
import { navigate } from '../lib/router.tsx';
import { Button, ErrorText, Field, Input, useAction } from '../ui/kit.tsx';

export function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const a = useAction(async () => {
    await login(email, password);
    navigate('/', true);
  }, errorMessage);
  return (
    <div className="flex min-h-full items-center justify-center bg-slate-900 p-4">
      <form
        className="w-full max-w-sm space-y-4 rounded-2xl bg-white p-6 shadow-xl"
        onSubmit={(e) => {
          e.preventDefault();
          void a.run();
        }}
      >
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">LubriFlow</h1>
          <p className="text-sm text-slate-500">Lubricentro y lavado, incluso sin internet.</p>
        </div>
        <Field label="Email">
          <Input
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            data-testid="email"
          />
        </Field>
        <Field label="Contraseña">
          <Input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            data-testid="password"
          />
        </Field>
        <ErrorText error={a.error} />
        <Button type="submit" className="w-full" disabled={a.busy} data-testid="login">
          {a.busy ? 'Ingresando…' : 'Ingresar'}
        </Button>
      </form>
    </div>
  );
}
