import { createPublicClient, http } from 'viem';
import { mainnet } from 'viem/chains';

const ETH_RPC = 'https://eth.llamarpc.com';

/** Mainnet client. viem resolves ENS through the Universal Resolver, including CCIP-Read. */
export const client = createPublicClient({ chain: mainnet, transport: http(ETH_RPC) });
