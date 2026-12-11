import { NextRequest } from 'next/server';
export const hasToken = (req: NextRequest) =>
  !!process.env.INGEST_TOKEN && req.headers.get('authorization') === `Bearer ${process.env.INGEST_TOKEN}`;
