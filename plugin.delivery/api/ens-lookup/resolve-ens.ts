import { client } from './_client.js';

export const config = { runtime: 'edge' };

function isBase58Address(addr: string): boolean {
  const base58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  return addr.length >= 32 && addr.length <= 44 && [...addr].every(c => base58.includes(c));
}

/**
 * Resolve ENS name to address
 */
export default async function handler(req: Request) {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const body = await req.json();
    const { name } = body;

    if (!name || typeof name !== 'string') {
      return new Response(JSON.stringify({ error: 'Missing required field: name' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const trimmed = name.trim().toLowerCase();

    // Handle .sol names via Bonfida SNS
    if (trimmed.endsWith('.sol')) {
      const domain = trimmed.replace(/\.sol$/, '');
      try {
        const response = await fetch(`https://sns-sdk-proxy.bonfida.workers.dev/resolve/${domain}`);
        if (response.ok) {
          const data = await response.json();
          const address = data.result || data.s;
          if (address) {
            return new Response(JSON.stringify({
              success: true,
              data: { name: trimmed, address, chain: 'solana', resolver: 'Bonfida SNS' },
            }), {
              headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' },
            });
          }
        }
        return new Response(JSON.stringify({
          success: true,
          data: { name: trimmed, address: null, chain: 'solana', error: 'Name not found' },
        }), {
          headers: { 'Content-Type': 'application/json' },
        });
      } catch {
        return new Response(JSON.stringify({
          success: false,
          error: 'Failed to resolve .sol name via Bonfida SNS',
        }), {
          status: 502,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // Handle .eth names via ENS
    if (trimmed.endsWith('.eth') || !trimmed.includes('.')) {
      const fullName = trimmed.endsWith('.eth') ? trimmed : `${trimmed}.eth`;

      try {
        // Resolve via the ENS Universal Resolver
        const address = await client.getEnsAddress({ name: fullName });

        if (address) {
          const resolver = await client.getEnsResolver({ name: fullName });
          return new Response(JSON.stringify({
            success: true,
            data: { name: fullName, address, chain: 'ethereum', resolver },
          }), {
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' },
          });
        }

        return new Response(JSON.stringify({
          success: true,
          data: { name: fullName, address: null, chain: 'ethereum', error: 'Name not resolved' },
        }), {
          headers: { 'Content-Type': 'application/json' },
        });
      } catch {
        return new Response(JSON.stringify({
          success: false,
          error: 'Failed to resolve .eth name via ENS',
        }), {
          status: 502,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    return new Response(JSON.stringify({ error: 'Unsupported name format. Use .eth or .sol names.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (error) {
    return new Response(JSON.stringify({
      error: error instanceof Error ? error.message : 'Server error',
    }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}

