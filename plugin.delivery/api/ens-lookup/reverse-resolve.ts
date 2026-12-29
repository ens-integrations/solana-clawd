import type { Address } from 'viem';

import { client } from './_client.js';

export const config = { runtime: 'edge' };

function isEthAddress(addr: string): addr is Address {
  return /^0x[0-9a-fA-F]{40}$/.test(addr);
}

function isBase58Address(addr: string): boolean {
  const base58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  return addr.length >= 32 && addr.length <= 44 && [...addr].every(c => base58.includes(c));
}

/**
 * Get ENS name for address (reverse resolution)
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
    const { address } = body;

    if (!address || typeof address !== 'string') {
      return new Response(JSON.stringify({ error: 'Missing required field: address' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Solana address — use Bonfida favorite domain
    if (isBase58Address(address)) {
      try {
        const response = await fetch(`https://sns-sdk-proxy.bonfida.workers.dev/favorite-domain/${address}`);
        if (response.ok) {
          const data = await response.json();
          const domain = data.result || data.s;
          if (domain) {
            return new Response(JSON.stringify({
              success: true,
              data: { address, name: `${domain}.sol`, chain: 'solana' },
            }), {
              headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' },
            });
          }
        }
        return new Response(JSON.stringify({
          success: true,
          data: { address, name: null, chain: 'solana' },
        }), {
          headers: { 'Content-Type': 'application/json' },
        });
      } catch {
        return new Response(JSON.stringify({
          success: false,
          error: 'Failed to reverse-resolve Solana address via Bonfida',
        }), {
          status: 502,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    // Ethereum address — ENS reverse resolution via the Universal Resolver
    if (isEthAddress(address)) {
      try {
        // Only returns a name that resolves back to this address
        const name = await client.getEnsName({ address });

        if (name) {
          const resolver = await client.getEnsResolver({
            name: `${address.toLowerCase().slice(2)}.addr.reverse`,
          });
          return new Response(JSON.stringify({
            success: true,
            data: { address, name, chain: 'ethereum', resolver },
          }), {
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' },
          });
        }

        return new Response(JSON.stringify({
          success: true,
          data: { address, name: null, chain: 'ethereum' },
        }), {
          headers: { 'Content-Type': 'application/json' },
        });
      } catch {
        return new Response(JSON.stringify({
          success: false,
          error: 'Failed to reverse-resolve Ethereum address',
        }), {
          status: 502,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    return new Response(JSON.stringify({
      error: 'Invalid address format. Provide an Ethereum (0x...) or Solana (base58) address.',
    }), {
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

