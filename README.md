# HouseholdTwin

[**Project website**](https://kktoucheme.github.io/HouseholdTwin/) · [Explore the 3D home](https://kktoucheme.github.io/HouseholdTwin/room/index.html) · [Browse household tasks](https://kktoucheme.github.io/HouseholdTwin/#tasks)

HouseholdTwin turns a single handheld RGB-D video of a home into a MuJoCo environment for robot learning. The furniture arrangement in the video defines the initial scene. A robot can pull a drawer by its handle, put an object on a refrigerator shelf, or carry tableware from one part of the home to another.

[![Preview of the robot setting the table in the reconstructed home](https://kktoucheme.github.io/HouseholdTwin/media/humanoid-place-setting/paired-start.jpg)](https://kktoucheme.github.io/HouseholdTwin/)

## From video to an interactive home

The input is a sequence of color and depth frames with camera intrinsics and recorded poses. Depth frames are fused into a room-scale point cloud. The 3D bounds of a piece of furniture are projected back into the video to select complementary views. A coding agent uses those views, a reference image and the measured dimensions to write a Blender model.

The compiler assigns visual meshes, collision geometry and interaction regions to the parts that move together. A drawer carries its handle and storage region as it slides. Objects inside move through contact. A curtain uses a deformable mesh with pinned and free regions so its hem can move when pulled.

## How a task fits a home

A task template names roles such as a bowl, two food items and a refrigerator shelf. The deployment process binds those roles to objects and regions available in the home. Subtask dependencies determine when a step can count. Contact, support, containment and joint state determine whether its conditions hold.

The featured home has **29 task templates and 102 subtasks**. In the leftovers task, the robot puts the chicken and carrot into the same bowl, then puts the loaded bowl in the refrigerator. The plate-stacking task uses the same dining table and checks two support contacts. The medium plate must rest on the large plate and the small plate on the medium plate.

## Open a Gym episode

With a source checkout and Python 3.11 or later, install the package from the repository root.

```bash
python -m pip install -e .
```

Use the directory containing a deployed `robocasa_tasks.json` catalog and its referenced scene deployments. The example opens one plate-stacking episode, reads the fixed and wrist cameras and takes one action.

```python
import gymnasium as gym
import household_twin  # Registers HouseholdTwin-v0.

with gym.make(
    "HouseholdTwin-v0",
    scene_path="/path/to/deployed-catalog",
    task="rc_size_sorting",
    observation_mode="rgb",
    primary_camera="fixed",
    wrist_camera="pi05_wrist",
) as env:
    observation, info = env.reset(seed=7)
    fixed_image = observation["rgb"]
    wrist_image = observation["wrist_rgb"]
    action = env.action_space.sample()
    observation, reward, terminated, truncated, info = env.step(action)
```

Policies can use Gymnasium directly. For policies that predict a sequence of actions, `AgentSession` exposes the action layout and accepts a chunk for execution. The project site also includes a recorded G1 episode. It pairs the policy's stages with camera views, drawer travel and gripper contact forces at the same simulation time.
