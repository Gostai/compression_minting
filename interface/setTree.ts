import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { CompressionMinting } from "../target/types/compression_minting";
import { GLOBAL_SEED, TOKEN_VAULT_SEED, LAMPORTS_PER_SOL, TOKEN_AMOUNT, TRANSFER_TOKEN_AMOUNT, month, MAX_USERS, TOKEN_AUTHORITY_SEED, BATCH_MAX, NUM_STAGES } from "./constant";
import {
  Keypair, PublicKey,
  Transaction,
  sendAndConfirmTransaction,
  ConfirmOptions
} from "@solana/web3.js";
import {
  ValidDepthSizePair,
  createAllocTreeIx,
  SPL_ACCOUNT_COMPRESSION_PROGRAM_ID,
  SPL_NOOP_PROGRAM_ID,
  ConcurrentMerkleTreeAccount,
} from "@solana/spl-account-compression";
import { assert, expect } from "chai";
import { createMint, getOrCreateAssociatedTokenAccount, mintTo, createTransferInstruction, TOKEN_PROGRAM_ID, Account } from "@solana/spl-token";
import { getReturnLog } from "./utils";
import * as borsh from "borsh";

//const N = BATCH_MAX, tests shows it 4  
const N = 4;


describe("compression_minting", () => {
  // Read the provider from the configured environmnet.
  const provider = anchor.AnchorProvider.env();
  // Configure the client to use the local cluster.
  anchor.setProvider(provider);
  //Read program Idl
  const program = anchor.workspace.CompressionMinting as Program<CompressionMinting>;

  const airdropAmount = 2 * LAMPORTS_PER_SOL;
  const confirmOptions: ConfirmOptions = { commitment: "confirmed" };

  let adminAta:Account;
  let userAta: Account;

  //Create reypairs 
  const admin = Keypair.fromSecretKey(
    new Uint8Array(
        JSON.parse(require("fs").readFileSync("/home/gorub/.config/solana/id.json", "utf-8"))
    )
);

const tokenMint = Keypair.fromSecretKey(
    new Uint8Array(
        JSON.parse(require("fs").readFileSync("./interface/keys/mint.json", "utf-8"))
    )
);

const userKey = Keypair.fromSecretKey(
    new Uint8Array(
        JSON.parse(require("fs").readFileSync("./interface/keys/user.json", "utf-8"))
    )
);

const beckendAuthority = Keypair.fromSecretKey(
    new Uint8Array(
        JSON.parse(require("fs").readFileSync("./interface/keys/beck.json", "utf-8"))
    )
);
  
  //Token vault for contract
  let contractVault = null;
  
  // Generate a new keypair for the Merkle tree account
  const merkleTree = Keypair.fromSecretKey(
    new Uint8Array(
        JSON.parse(require("fs").readFileSync("./interface/keys/merkl.json", "utf-8"))
    )
);

  // Get MerkleTree params for node number
  const getMaxDepth = (itemCount: number) => {
    if (itemCount === 0) {
      return 0;
    }
    return Math.ceil(Math.log2(itemCount));
  };

  const depth = getMaxDepth(MAX_USERS);
  console.log(`Num users:${MAX_USERS} depth: ${depth}`);
  

  //Find PDA for contact state
  const [globalStateAddr, _g] = PublicKey.findProgramAddressSync(
    [Buffer.from(GLOBAL_SEED)],
    program.programId
  );

  // Derive the PDA to use as the tree authority for the Merkle tree account
  const [treeAuthority, _t] = PublicKey.findProgramAddressSync(
    [merkleTree.publicKey.toBuffer()],
    program.programId,
  );

  //Find PDA for contract token vault
  const [vaultPDA, _v] = PublicKey.findProgramAddressSync(
    [Buffer.from(TOKEN_VAULT_SEED)],
    program.programId
  );

  //Find PDA for contract signer
  const [vaultSigner, _s] = PublicKey.findProgramAddressSync(
    [Buffer.from(TOKEN_AUTHORITY_SEED)],
    program.programId
  );
 
  it("Creates a new minting tree", async () => {

    const maxDepthSizePair: ValidDepthSizePair = {
      maxDepth: 16,
      maxBufferSize: 64,
    };
    const canopyDepth = 0;

    // Instruction to create a new account with the required space for the tree
    const allocTreeIx = await createAllocTreeIx(
      provider.connection,
      merkleTree.publicKey,
      beckendAuthority.publicKey,
      maxDepthSizePair,
      canopyDepth,
    );

    // Instruction to set tree
    const ix = await program.methods
      .setTree(maxDepthSizePair.maxDepth, maxDepthSizePair.maxBufferSize)
      .accounts({
        globalState: globalStateAddr,
        beckend: beckendAuthority.publicKey,
        merkleTree: merkleTree.publicKey,
        treeAuthority,
        logWrapper: SPL_NOOP_PROGRAM_ID,
        compressionProgram: SPL_ACCOUNT_COMPRESSION_PROGRAM_ID,
      })
      .instruction();

    const tx = new Transaction().add(
      allocTreeIx,
      ix
    );

    await sendAndConfirmTransaction(provider.connection, tx, [beckendAuthority, merkleTree]);


    // Fetch the Merkle tree account to confirm it’s initialized
    const merkleTreeAccount =
      await ConcurrentMerkleTreeAccount.fromAccountAddress(
        provider.connection,
        merkleTree.publicKey,
      );
    assert(merkleTreeAccount, "Merkle tree should be initialized");
  });

 
});
