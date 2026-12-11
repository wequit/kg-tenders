import { NextRequest, NextResponse } from 'next/server';
import { webhookSecret } from '@/lib/tgsecret';

// Однократная настройка бота: говорим Telegram, куда слать сообщения. Защищено INGEST_TOKEN.
export async function GET(req: NextRequest) {
  if (!process.env.INGEST_TOKEN || req.nextUrl.searchParams.get('token') !== process.env.INGEST_TOKEN) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const url = `https://${req.headers.get('host')}/api/tg/webhook`;
  const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/setWebhook`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, secret_token: webhookSecret(), allowed_updates: ['message'] }),
  });
  return NextResponse.json({ url, telegram: await r.json() });
}
