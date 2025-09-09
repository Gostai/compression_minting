use std::cmp::min;
use crate::*;

pub fn get_stage_unlocked_amount(
    //ctx: &Context<Claim>,
    unix_timestamp: i64,
    user_stage: &UserStage,
    system_stage: &Stage,
) -> u64 {
    
    if (unix_timestamp as u64) < system_stage.tge_timestamp {
        return 0;
    }    
    let stage_tge_amount: u64 = user_stage.amount * system_stage.percent as u64 / 100;
  
    let vesting_start = system_stage.tge_timestamp + system_stage.cliff_duration;
    
    if (unix_timestamp as u64) < vesting_start {
        return stage_tge_amount;
    }
    let total_vested_amount = user_stage.amount - stage_tge_amount;
    
    let elapsed = min(
        (unix_timestamp as u64) - vesting_start,
        system_stage.vesting_duration,
    );
    
    let stage_vested_amount: u64 =
        elapsed as u64 * total_vested_amount / system_stage.vesting_duration as u64;
    
    stage_tge_amount + stage_vested_amount    
}

pub fn get_unlocked_amount(    
    unix_timestamp: i64,
    user_stage: &Vec<UserStage>,
    stages: &Vec<Stage>,
) -> u64 {
    let mut amount: u64 = 0;

    for (i, system_stage) in stages.iter().enumerate() {
        amount += get_stage_unlocked_amount(unix_timestamp, &user_stage[i], system_stage);
    }
    
    amount
}

pub fn get_claimable_amount(
    unix_timestamp: i64,
    stages_conditions:&Vec<Stage>,
    user_state: &IncomingUserState,    
) -> u64 {
    return get_unlocked_amount(unix_timestamp, &user_state.stages,stages_conditions) - user_state.claimed;
}

pub fn create_user_state(
    leaf_node: [u8; 32],
    user: Pubkey,
    stages: Vec<UserStage>,
    claimed: u64,
) -> UserState {
    UserState {
        leaf_node,
        user,
        stages,
        claimed,
    }
}