import { namehash, parseAbi, toHex, zeroAddress } from 'viem';
import { packetToBytes } from 'viem/ens';

import { client } from './_client.js';

export const config = { runtime: 'edge' };

// Mainnet deployments: https://docs.ens.domains/learn/deployments
const ETH_REGISTRAR = '0xD6D8369e55c94Ae8AFA714E6cF7AB5bE54D5CC81';
const UNIVERSAL_HELPER = '0x46AE127D14683Ac74eF151e46ae2117A1A25C676';
const ENS_V1_REGISTRY = '0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e';

// The contract reads below pass `authorizationList: undefined` because viem's types require
// the key when strictNullChecks is off, as it is in this project's tsconfig.

/** Owner in ENSv2, or in the ENSv1 registry for names that have not migrated yet */
async function getOwner(name: string): Promise<string | undefined> {
  const v2Owner = await client.readContract({
    address: UNIVERSAL_HELPER,
    abi: parseAbi(['function findExactOwner(bytes name) view returns (address)']),
    functionName: 'findExactOwner',
    args: [toHex(packetToBytes(name))],
    authorizationList: undefined,
  });
  if (v2Owner !== zeroAddress) return v2Owner;

  const v1Owner = await client.readContract({
    address: ENS_V1_REGISTRY,
    abi: parseAbi(['function owner(bytes32 node) view returns (address)']),
    functionName: 'owner',
    args: [namehash(name)],
    authorizationList: undefined,
  });
  return v1Owner === zeroAddress ? undefined : v1Owner;
}

function isValidName(name: string): boolean {
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(name);
}

/**
 * Check if ENS/SNS name is available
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

    const cleanName = name.trim().toLowerCase().replace(/\.(eth|sol)$/, '');

    if (!isValidName(cleanName)) {
      return new Response(JSON.stringify({
        error: 'Invalid name format. Use alphanumeric characters and hyphens only.',
      }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const availability: Record<string, { available: boolean; fullName: string; owner?: string }> = {};

    // Check .sol availability via Bonfida SNS
    try {
      const solRes = await fetch(`https://sns-sdk-proxy.bonfida.workers.dev/resolve/${cleanName}`);
      if (solRes.ok) {
        const solData = await solRes.json();
        const owner = solData.result || solData.s;
        if (owner) {
          availability.sol = { available: false, fullName: `${cleanName}.sol`, owner };
        } else {
          availability.sol = { available: true, fullName: `${cleanName}.sol` };
        }
      } else {
        availability.sol = { available: true, fullName: `${cleanName}.sol` };
      }
    } catch {
      availability.sol = { available: true, fullName: `${cleanName}.sol` };
    }

    // Check .eth availability via the ENSv2 ETH Registrar
    try {
      if (cleanName.length < 3) {
        // ENS names < 3 chars are not registrable
        availability.eth = { available: false, fullName: `${cleanName}.eth` };
      } else {
        const fullName = `${cleanName}.eth`;
        const available = await client.readContract({
          address: ETH_REGISTRAR,
          abi: parseAbi(['function isAvailable(string label) view returns (bool)']),
          functionName: 'isAvailable',
          args: [cleanName],
          authorizationList: undefined,
        });
        availability.eth = available
          ? { available, fullName }
          : { available, fullName, owner: await getOwner(fullName) };
      }
    } catch {
      availability.eth = { available: false, fullName: `${cleanName}.eth` };
    }

    return new Response(JSON.stringify({
      success: true,
      data: { name: cleanName, availability },
    }), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' },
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
