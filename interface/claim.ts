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
  
  // Generate a new keypair for the Merkle tree account
  const merkleTree = Keypair.fromSecretKey(
    new Uint8Array(
        JSON.parse(require("fs").readFileSync("./interface/keys/merkl.json", "utf-8"))
    )
);

  //Create types to provide stages to contact
  //Inner stage type for array
  type Stage = {
    index: anchor.BN,
    amount: anchor.BN,
  }
  // User state time that is provided to contract
  type User = {
    index: anchor.BN,
    user: PublicKey,
    stages: Stage[],
    claimed: anchor.BN
  }
  //Generate Users array for test
  let usersKP: Keypair[] = [];
  usersKP.push(userKey);

  for (let i = 0; i < N-1; i++) {
    usersKP.push(Keypair.generate());
  }

  //Generate stages array for users state
  let stagesArr: Stage[] = [];

  for (let i = 0; i < NUM_STAGES; i++) {
    stagesArr.push({
      index: new anchor.BN(i + 1),
      amount: new anchor.BN(100)
    });
  }
  //Genearte users state
  let usersState: User[] = [];
  let userIndex = 0;

  for (let key of usersKP) {
    usersState.push({
      index: new anchor.BN(userIndex),
      user: key.publicKey,
      stages: stagesArr,
      claimed: new anchor.BN(0)
    })
  }  

  //Geting first user to claime
  const firstUserIndex = 0;
  let user = usersKP[firstUserIndex];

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
 

  it("Claim users amount", async () => {

    //const actualClaimed=463;
    //usersState[firstUserIndex].claimed=new anchor.BN(actualClaimed);

    //Create token ATA to user to claim
    userAta = await getOrCreateAssociatedTokenAccount(
      provider.connection,
      user, //payer
      tokenMint.publicKey,
      user.publicKey //owner
    );

    const userBalanceBefore = (await provider.connection.getTokenAccountBalance(userAta.address))
      .value.amount;
    console.log(`userBalanceBefore amount: ${userBalanceBefore}`);

    const merkleTreeAccount =
      await ConcurrentMerkleTreeAccount.fromAccountAddress(
        provider.connection,
        merkleTree.publicKey,
      );

    const rootKey = merkleTreeAccount.tree.changeLogs[0].root;
    const root = Array.from(rootKey.toBuffer());

    // Instruction to claim 
    const tx = await program.methods
      .claim(
        usersState[firstUserIndex].index,
        root,
        usersState[firstUserIndex],
      )
      .accounts({
        merkleTree: merkleTree.publicKey,
        treeAuthority,
        globalState: globalStateAddr,
        beckend: beckendAuthority.publicKey,
        vaultTokenAccount: vaultPDA,
        vaultAuthority: vaultSigner,
        userTokenAccount: userAta.address,

        logWrapper: SPL_NOOP_PROGRAM_ID,
        compressionProgram: SPL_ACCOUNT_COMPRESSION_PROGRAM_ID,
      })
      .signers([beckendAuthority])
      .rpc(confirmOptions);

    let t = await provider.connection.getTransaction(tx, {
      commitment: "confirmed",
    });

    const [_key, _data, buffer] = getReturnLog(t);    

    const reader = new borsh.BinaryReader(buffer);
    const returnedAmount = reader.readU64().toNumber();
    
    console.log("Returned claimed amount: ",returnedAmount )
    

    const userBalanceAfter = (await provider.connection.getTokenAccountBalance(userAta.address))
      .value.amount;
    console.log(`userBalanceAfter amount: ${userBalanceAfter}`);

    assert(userBalanceAfter > userBalanceBefore);
    assert(Number(userBalanceAfter) == returnedAmount + Number(userBalanceBefore));
    // Update user state on beckend
    usersState[firstUserIndex].claimed=new anchor.BN(returnedAmount);
  });
  
});
